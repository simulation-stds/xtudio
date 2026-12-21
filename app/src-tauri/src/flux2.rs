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

const REQUIREMENTS: &str = include_str!("../flux2/requirements.txt");

fn runtime() -> Result<Runtime, String> {
    let recipe = format!(
        "{}\n{REQUIREMENTS}\n{FLUX2_RUNNER_SCRIPT}\n{FLUX2_STATUS_SCRIPT}",
        linux_runtimes::cuda_python_recipe()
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

fn import_legacy_cache(previous: &Path, destination: &Path) -> Result<(), String> {
    if !previous.is_dir() || destination.exists() {
        return Ok(());
    }
    let parent = destination.parent().ok_or("Invalid FLUX.2 cache path.")?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let staging = tempfile::tempdir_in(parent).map_err(|error| error.to_string())?;
    let copied = staging.path().join("hub");
    let copy = Command::new("cp").args(["-a", "--reflink=auto", "--"])
        .arg(previous).arg(&copied).status().map_err(|error| error.to_string())?;
    if !copy.success() {
        return Err("Could not import the existing FLUX.2 model cache.".into());
    }
    fs::rename(copied, destination).map_err(|error| error.to_string())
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
    let mut log = String::new();
    // Import the existing model snapshot before setup checks, preserving the
    // old checkout's cache. The normal worker verifies the selected pipeline.
    let previous = linux_runtimes::legacy_checkout().join("tools/flux2/cache/hub");
    let destination = cache()?.join("hub");
    import_legacy_cache(&previous, &destination)?;
    linux_runtimes::install_cuda_python(app, root, "FLUX.2", &mut log)?;
    run_stage_with_heartbeat(
        app,
        "FLUX.2 verification",
        &mut worker(root, "check_flux2.py")?,
        None,
        None,
        &mut log,
        Some(Duration::from_secs(15)),
        None,
    )?;
    linux_runtimes::require_probe(&log, &["ready", "pipelineReady"])?;
    let output_path = installation.publish()?.display().to_string();
    Ok(JobResult { output_path, log })
}


#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn imports_existing_hf_cache_with_snapshot_links() {
        let temp = tempfile::tempdir().unwrap();
        let source = temp.path().join("legacy/hub");
        let target = temp.path().join("managed/hub");
        fs::create_dir_all(source.join("blobs")).unwrap();
        fs::create_dir_all(source.join("snapshots/revision")).unwrap();
        fs::write(source.join("blobs/model"), b"fixture weights").unwrap();
        std::os::unix::fs::symlink("../../blobs/model", source.join("snapshots/revision/model")).unwrap();
        import_legacy_cache(&source, &target).unwrap();
        assert_eq!(fs::read(target.join("snapshots/revision/model")).unwrap(), b"fixture weights");
        assert_eq!(fs::read_link(target.join("snapshots/revision/model")).unwrap(), PathBuf::from("../../blobs/model"));
        assert!(source.join("blobs/model").is_file());
    }
}
