//! Wan 2.1 text-to-video in a verified, profile-aware Linux runtime.
use crate::{
    linux_runtimes::{self, Runtime},
    run_stage, run_stage_with_heartbeat, JobResult, CANCEL_UPSCALE, WAN21_REPO_URL,
};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    process::Command,
    time::Duration,
};

const REPO_REVISION: &str = "9737cba9c1c3c4d04b33fcad41c111989865d315";
const WORKER: &str = include_str!("wan21_runner.py");
const REQUIREMENTS: &str = include_str!("../wan21/requirements.txt");
const WEIGHTS: &str = include_str!("../wan21/weights.json");

fn runtime() -> Result<Runtime, String> {
    let recipe = format!(
        "{}\n{REPO_REVISION}\n{REQUIREMENTS}\n{WEIGHTS}",
        linux_runtimes::cuda_python_recipe(),
    );
    Runtime::new("wan21", &format!("{:x}", Sha256::digest(recipe)))
}

pub(crate) fn root() -> Result<PathBuf, String> {
    Ok(runtime()?.selected(&linux_runtimes::store()?.join("uninstalled/wan21")))
}

pub(crate) fn model(root: &Path) -> PathBuf {
    root.join("models/Wan2.1-T2V-1.3B")
}

fn manifest() -> BTreeMap<String, String> {
    serde_json::from_str(WEIGHTS).expect("embedded Wan 2.1 weights manifest")
}

pub(crate) fn model_ready(root: &Path) -> bool {
    root.join(".verified").is_file()
        && manifest()
            .keys()
            .all(|name| model(root).join(name).is_file())
}

pub(crate) fn ready(root: &Path) -> bool {
    root.join(".verified").is_file()
        && root.join("env/bin/python").is_file()
        && root.join("repo/wan/text2video.py").is_file()
}

fn worker(root: &Path, mode: &str) -> Command {
    let mut command = Command::new(root.join("env/bin/python"));
    command
        .args(["-c", WORKER])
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

pub(crate) fn command(root: &Path, mode: &str) -> Result<Command, String> {
    if !ready(root) {
        return Err("Install the Wan 2.1 Linux runtime in Settings first.".into());
    }
    let mut command = worker(root, mode);
    if mode == "run" {
        let ffmpeg = crate::find_tool("ffmpeg").ok_or("Wan 2.1 needs FFmpeg to save MP4 video.")?;
        command.env("IMAGEIO_FFMPEG_EXE", ffmpeg);
    }
    Ok(command)
}

fn setup_repo(
    app: &tauri::AppHandle,
    target: &Path,
    legacy_repo: &Path,
    log: &mut String,
) -> Result<(), String> {
    let git = crate::find_tool("git").ok_or("Wan 2.1 needs Git to install its upstream source.")?;
    let mut init = Command::new(&git);
    init.arg("init").arg("--quiet").arg(target);
    run_stage(app, "Wan 2.1 repository", &mut init, None, None, log)?;
    let revision = format!("{REPO_REVISION}^{{commit}}");
    let has_revision = |repo: &Path| {
        Command::new(&git)
            .arg("-C")
            .arg(repo)
            .args(["cat-file", "-e", &revision])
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
            fetch.arg(WAN21_REPO_URL);
        }
        fetch.arg(REPO_REVISION);
        run_stage(app, "Wan 2.1 pinned source", &mut fetch, None, None, log)?;
    }
    let mut checkout = Command::new(&git);
    checkout
        .arg("-C")
        .arg(target)
        .args(["checkout", "--detach", REPO_REVISION]);
    run_stage(
        app,
        "Wan 2.1 source checkout",
        &mut checkout,
        None,
        None,
        log,
    )
}

pub(crate) fn install(app: &tauri::AppHandle) -> Result<JobResult, String> {
    let _guard = crate::WAN21_LOCK
        .try_lock()
        .map_err(|_| "WAN 2.1 is already in use.")?;
    let current = root()?;
    let installation = runtime()?.begin()?;
    let root = installation.path();
    let legacy = linux_runtimes::legacy_checkout().join("tools/wan21");
    crate::jobs::reset_legacy(&CANCEL_UPSCALE);
    let mut log = String::new();
    setup_repo(app, &root.join("repo"), &legacy.join("repo"), &mut log)?;
    for (name, data) in [
        ("requirements.txt", REQUIREMENTS),
        ("weights.json", WEIGHTS),
    ] {
        fs::write(root.join(name), data).map_err(|error| error.to_string())?;
    }
    linux_runtimes::install_cuda_python(app, root, "Wan 2.1", &mut log)?;
    let mut probe = worker(root, "probe");
    probe.arg("--repo").arg(root.join("repo"));
    run_stage(
        app,
        "Wan 2.1 CUDA verification",
        &mut probe,
        None,
        None,
        &mut log,
    )?;
    linux_runtimes::require_probe(&log, &["ready", "cudaAvailable"])?;

    crate::emit_progress(
        app,
        "Wan 2.1 model",
        "Looking for existing Wan 2.1 model files.".into(),
    );
    let names = manifest();
    let entries: Vec<_> = names.keys().map(String::as_str).collect();
    let model_path = model(root);
    linux_runtimes::seed(&model(&current), &model_path, &entries)?;
    linux_runtimes::seed(&model(&legacy), &model_path, &entries)?;
    let mut prepare = worker(root, "prepare");
    prepare
        .arg("--model-path")
        .arg(&model_path)
        .arg("--manifest")
        .arg(root.join("weights.json"));
    run_stage_with_heartbeat(
        app,
        "Wan 2.1 model verification",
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

pub(crate) fn detach() -> Result<JobResult, String> {
    let _guard = crate::WAN21_LOCK
        .try_lock()
        .map_err(|_| "WAN 2.1 is already in use.")?;
    let output_path = root()?.display().to_string();
    runtime()?.detach()?;
    Ok(JobResult {
        output_path,
        log: "Wan 2.1 was removed from this workspace.".into(),
    })
}
