//! Wan video generation in a verified, profile-aware Linux runtime.
use crate::{
    linux_runtimes::{self, Runtime},
    run_stage, run_stage_with_heartbeat, JobResult, CANCEL_UPSCALE,
};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
    time::Duration,
};

const REQUIREMENTS: &str = include_str!("../wan21/requirements.txt");

pub(crate) struct WanRuntime {
    id: &'static str,
    label: &'static str,
    revision: &'static str,
    repo_url: &'static str,
    model_folder: &'static str,
    entrypoint: &'static str,
    worker_code: &'static str,
    weights: &'static str,
    lock: &'static Mutex<()>,
}

pub(crate) const WAN21: WanRuntime = WanRuntime {
    id: "wan21",
    label: "Wan 2.1",
    revision: "9737cba9c1c3c4d04b33fcad41c111989865d315",
    repo_url: crate::WAN21_REPO_URL,
    model_folder: "Wan2.1-T2V-1.3B",
    entrypoint: "repo/wan/text2video.py",
    worker_code: concat!(
        include_str!("wan_linux.py"),
        "\n",
        include_str!("wan21_runner.py")
    ),
    weights: include_str!("../wan21/weights.json"),
    lock: &crate::WAN21_LOCK,
};

pub(crate) const WAN22: WanRuntime = WanRuntime {
    id: "wan22",
    label: "Wan 2.2",
    revision: "42bf4cfaa384bc21833865abc2f9e6c0e67233dc",
    repo_url: crate::WAN22_REPO_URL,
    model_folder: "Wan2.2-TI2V-5B",
    entrypoint: "repo/wan/textimage2video.py",
    worker_code: concat!(
        include_str!("wan_linux.py"),
        "\n",
        include_str!("wan22_runner.py")
    ),
    weights: include_str!("../wan22/weights.json"),
    lock: &crate::WAN22_LOCK,
};

impl WanRuntime {
    fn runtime(&self) -> Result<Runtime, String> {
        let recipe = format!(
            "{}\n{}\n{REQUIREMENTS}\n{}",
            linux_runtimes::cuda_python_recipe(),
            self.revision,
            self.weights,
        );
        Runtime::new(self.id, &format!("{:x}", Sha256::digest(recipe)))
    }

    pub(crate) fn root(&self) -> Result<PathBuf, String> {
        Ok(self
            .runtime()?
            .selected(&linux_runtimes::store()?.join("uninstalled").join(self.id)))
    }

    pub(crate) fn model(&self, root: &Path) -> PathBuf {
        root.join("models").join(self.model_folder)
    }

    fn manifest(&self) -> BTreeMap<String, String> {
        serde_json::from_str(self.weights).expect("embedded Wan weights manifest")
    }

    pub(crate) fn model_ready(&self, root: &Path) -> bool {
        root.join(".verified").is_file()
            && self
                .manifest()
                .keys()
                .all(|name| self.model(root).join(name).is_file())
    }

    pub(crate) fn ready(&self, root: &Path) -> bool {
        root.join(".verified").is_file()
            && root.join("env/bin/python").is_file()
            && root.join(self.entrypoint).is_file()
    }

    fn worker(&self, root: &Path, mode: &str) -> Command {
        let mut command = Command::new(root.join("env/bin/python"));
        command
            .args(["-c", self.worker_code])
            .arg(mode)
            .env("HF_HOME", root.join("cache"))
            .env("HF_XET_NUM_CONCURRENT_RANGE_GETS", "4")
            .env("HF_HUB_DOWNLOAD_TIMEOUT", "90")
            .env("PYTHONNOUSERSITE", "1")
            .env("PYTHONUNBUFFERED", "1")
            .env("PYTHONDONTWRITEBYTECODE", "1")
            .env("CUDA_DEVICE_ORDER", "PCI_BUS_ID")
            .env("PYTORCH_ALLOC_CONF", "expandable_segments:True")
            .env_remove("PYTHONHOME")
            .env_remove("PYTHONPATH")
            .env_remove("CUDA_VISIBLE_DEVICES")
            .env_remove("HF_HUB_CACHE")
            .env_remove("TRANSFORMERS_CACHE");
        command
    }

    pub(crate) fn command(&self, root: &Path, mode: &str) -> Result<Command, String> {
        if !self.ready(root) {
            return Err(format!(
                "Install the {} Linux runtime in Settings first.",
                self.label
            ));
        }
        let mut command = self.worker(root, mode);
        if mode == "run" {
            let ffmpeg = crate::find_tool("ffmpeg")
                .ok_or_else(|| format!("{} needs FFmpeg to save MP4 video.", self.label))?;
            command.env("IMAGEIO_FFMPEG_EXE", ffmpeg);
        }
        Ok(command)
    }

    pub(crate) fn install(&self, app: &tauri::AppHandle) -> Result<JobResult, String> {
        let _guard = self
            .lock
            .try_lock()
            .map_err(|_| format!("{} is already in use.", self.label))?;
        let current = self.root()?;
        let installation = self.runtime()?.begin()?;
        let root = installation.path();
        let legacy = linux_runtimes::legacy_checkout()
            .join("tools")
            .join(self.id);
        crate::jobs::reset_legacy(&CANCEL_UPSCALE);
        let mut log = String::new();
        setup_repo(
            self,
            app,
            &root.join("repo"),
            &legacy.join("repo"),
            &mut log,
        )?;
        for (name, data) in [
            ("requirements.txt", REQUIREMENTS),
            ("weights.json", self.weights),
        ] {
            fs::write(root.join(name), data).map_err(|error| error.to_string())?;
        }
        linux_runtimes::install_cuda_python(app, root, self.label, &mut log)?;
        let mut probe = self.worker(root, "probe");
        probe.arg("--repo").arg(root.join("repo"));
        run_stage(
            app,
            &format!("{} CUDA verification", self.label),
            &mut probe,
            None,
            None,
            &mut log,
        )?;
        linux_runtimes::require_probe(&log, &["ready", "cudaAvailable"])?;

        crate::emit_progress(
            app,
            &format!("{} model", self.label),
            format!("Looking for existing {} model files.", self.label),
        );
        let names = self.manifest();
        let entries: Vec<_> = names.keys().map(String::as_str).collect();
        let model_path = self.model(root);
        linux_runtimes::seed(&self.model(&current), &model_path, &entries)?;
        linux_runtimes::seed(&self.model(&legacy), &model_path, &entries)?;
        let mut prepare = self.worker(root, "prepare");
        prepare
            .arg("--model-path")
            .arg(&model_path)
            .arg("--manifest")
            .arg(root.join("weights.json"));
        run_stage_with_heartbeat(
            app,
            &format!("{} model verification", self.label),
            &mut prepare,
            None,
            None,
            &mut log,
            Some(Duration::from_secs(15)),
            None,
        )?;
        let output_path = installation.publish()?.display().to_string();
        Ok(JobResult { output_path, log })
    }

    pub(crate) fn detach(&self) -> Result<JobResult, String> {
        let _guard = self
            .lock
            .try_lock()
            .map_err(|_| format!("{} is already in use.", self.label))?;
        let output_path = self.root()?.display().to_string();
        self.runtime()?.detach()?;
        Ok(JobResult {
            output_path,
            log: format!("{} was removed from this workspace.", self.label),
        })
    }
}

fn setup_repo(
    tool: &WanRuntime,
    app: &tauri::AppHandle,
    target: &Path,
    legacy_repo: &Path,
    log: &mut String,
) -> Result<(), String> {
    let revision = tool.revision;
    let git = crate::find_tool("git")
        .ok_or_else(|| format!("{} needs Git to install its upstream source.", tool.label))?;
    let mut init = Command::new(&git);
    init.arg("init").arg("--quiet").arg(target);
    run_stage(
        app,
        &format!("{} repository", tool.label),
        &mut init,
        None,
        None,
        log,
    )?;
    let revision_check = format!("{revision}^{{commit}}");
    let has_revision = |repo: &Path| {
        Command::new(&git)
            .arg("-C")
            .arg(repo)
            .args(["cat-file", "-e", &revision_check])
            .output()
            .is_ok_and(|output| output.status.success())
    };
    if !has_revision(target) {
        let mut fetch = Command::new(&git);
        fetch
            .arg("-C")
            .arg(target)
            .args(["fetch", "--depth", "1", "--no-tags"]);
        if has_revision(legacy_repo) {
            fetch.arg(legacy_repo);
        } else {
            fetch.arg(tool.repo_url);
        }
        fetch.arg(revision);
        run_stage(
            app,
            &format!("{} pinned source", tool.label),
            &mut fetch,
            None,
            None,
            log,
        )?;
    }
    let mut checkout = Command::new(&git);
    checkout
        .arg("-C")
        .arg(target)
        .args(["checkout", "--detach", revision]);
    run_stage(
        app,
        &format!("{} source checkout", tool.label),
        &mut checkout,
        None,
        None,
        log,
    )
}
