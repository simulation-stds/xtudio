//! Native Linux FLUX.2 runtime and profile-aware model cache.
use crate::{
    linux_runtimes::{self, Runtime},
    run_stage_with_heartbeat, JobResult, CANCEL_UPSCALE, FLUX2_MODEL_ID, FLUX2_RUNNER_SCRIPT,
    FLUX2_STATUS_SCRIPT,
};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    time::Duration,
};

const PYTHON: &str = "3.11";
const TORCH_INDEX: &str = "https://download.pytorch.org/whl/cu128";
const TORCH: &[&str] = &["torch==2.8.0+cu128", "torchvision==0.23.0+cu128"];
const REQUIREMENTS: &str = include_str!("../flux2/requirements.txt");

fn runtime() -> Result<Runtime, String> {
    let recipe = format!(
        "{PYTHON}\n{TORCH_INDEX}\n{TORCH:?}\n{REQUIREMENTS}\n{FLUX2_RUNNER_SCRIPT}\n{FLUX2_STATUS_SCRIPT}"
    );
    Runtime::new("flux2", &format!("{:x}", Sha256::digest(recipe)))
}

pub(crate) fn root() -> Result<PathBuf, String> {
    Ok(runtime()?.selected(&linux_runtimes::store()?.join("uninstalled/flux2")))
}

pub(crate) fn cache() -> Result<PathBuf, String> {
    if linux_runtimes::staging() {
        linux_runtimes::profile_data("flux2-cache", FLUX2_MODEL_ID)
    } else {
        Ok(linux_runtimes::store()?.join("assets/flux2"))
    }
}

fn python(root: &Path) -> PathBuf {
    root.join("env/bin/python")
}

pub(crate) fn ready(root: &Path) -> bool {
    root.join(".verified").is_file() && python(root).is_file()
}

fn worker(root: &Path, script: &str) -> Result<Command, String> {
    let mut command = Command::new(python(root));
    command
        .arg(root.join(script))
        .env("HF_HOME", cache()?)
        .env("HF_XET_NUM_CONCURRENT_RANGE_GETS", "4")
        .env("HF_HUB_DOWNLOAD_TIMEOUT", "90")
        .env("PYTHONNOUSERSITE", "1")
        .env("PYTHONUNBUFFERED", "1")
        .env("CUDA_DEVICE_ORDER", "PCI_BUS_ID")
        .env_remove("PYTHONPATH")
        .env_remove("PYTHONHOME")
        .env_remove("CUDA_VISIBLE_DEVICES")
        .env_remove("HF_HUB_CACHE")
        .env_remove("TRANSFORMERS_CACHE");
    Ok(command)
}

pub(crate) fn command(root: &Path, script: &str) -> Result<Command, String> {
    if !ready(root) {
        return Err("Install the FLUX.2 Linux runtime in Settings first.".into());
    }
    worker(root, script)
}

fn setup_stage(
    app: &tauri::AppHandle,
    command: &mut Command,
    stage: &str,
    log: &mut String,
) -> Result<(), String> {
    linux_runtimes::configure_uv(command)?;
    command
        .env("UV_CONCURRENT_DOWNLOADS", "2")
        .env("UV_CONCURRENT_BUILDS", "1")
        .env("UV_HTTP_TIMEOUT", "120");
    run_stage_with_heartbeat(
        app,
        stage,
        command,
        None,
        None,
        log,
        Some(Duration::from_secs(15)),
        None,
    )
}

pub(crate) fn install(app: &tauri::AppHandle) -> Result<JobResult, String> {
    let installation = runtime()?.begin()?;
    let root = installation.path();
    crate::jobs::reset_legacy(&CANCEL_UPSCALE);
    for (name, contents) in [
        ("run_flux2.py", FLUX2_RUNNER_SCRIPT),
        ("check_flux2.py", FLUX2_STATUS_SCRIPT),
        ("requirements.txt", REQUIREMENTS),
    ] {
        fs::write(root.join(name), contents.trim_start()).map_err(|error| error.to_string())?;
    }
    let uv = crate::vosr::installer(app, root)?;
    let interpreter = python(root);
    let mut log = String::new();
    if !interpreter.is_file() {
        let mut create = Command::new(&uv);
        create
            .args(["venv", "--managed-python", "--python", PYTHON])
            .arg(root.join("env"));
        setup_stage(app, &mut create, "FLUX.2 Python environment", &mut log)?;
    }
    let mut torch = Command::new(&uv);
    torch
        .args(["pip", "install", "--python"])
        .arg(&interpreter)
        .args(["--index-url", TORCH_INDEX])
        .args(TORCH);
    setup_stage(app, &mut torch, "FLUX.2 CUDA packages", &mut log)?;
    let mut libraries = Command::new(&uv);
    libraries
        .args(["pip", "install", "--python"])
        .arg(&interpreter)
        .arg("--only-binary=:all:")
        .arg("-r")
        .arg(root.join("requirements.txt"));
    setup_stage(app, &mut libraries, "FLUX.2 inference libraries", &mut log)?;
    setup_stage(
        app,
        &mut worker(root, "check_flux2.py")?,
        "FLUX.2 verification",
        &mut log,
    )?;
    linux_runtimes::require_probe(&log, &["ready", "pipelineReady"])?;
    let output_path = installation.publish()?.display().to_string();
    Ok(JobResult { output_path, log })
}
