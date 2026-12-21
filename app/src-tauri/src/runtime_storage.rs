//! Storage inspection, isolated relocation and automatic maintenance.
use std::{
    fs::{self, File, OpenOptions},
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
    time::{Duration, SystemTime},
};

use tauri::Manager;

pub(crate) struct DesktopLease(pub(crate) Mutex<Option<File>>);

const WORKER: &str = include_str!("runtime_storage.py");
const LIFECYCLE: &str = include_str!("runtime_lifecycle.py");

fn lock_path(root: &Path) -> Result<PathBuf, String> {
    let path = root.file_name().ok_or("Invalid runtime root")?;
    let mut name = std::ffi::OsString::from(".");
    name.push(path);
    name.push(".xtudio-storage.lock");
    Ok(root.with_file_name(name))
}

// Held for the lifetime of an Xtudio process. The migration worker takes the
// matching exclusive flock before copying or exchanging directories.
pub(crate) fn desktop_lease(root: &Path) -> Result<File, String> {
    let path = lock_path(root)?;
    fs::create_dir_all(path.parent().ok_or("Invalid runtime root")?).map_err(|e| e.to_string())?;
    let file = OpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .truncate(false)
        .open(&path)
        .map_err(|e| e.to_string())?;
    file.try_lock_shared().map_err(|_| {
        "The Xtudio runtime store is being moved. Try again after migration.".to_owned()
    })?;
    Ok(file)
}

fn worker(root: &Path, action: &str) -> Command {
    let mut command = Command::new("python3");
    command
        .args(["-B", "-c", WORKER, "--root"])
        .arg(root)
        .arg(action);
    command
}

pub(crate) async fn runtime_storage_info() -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let _storage = if crate::linux_runtimes::automatic_storage_enabled() {
            Some(crate::jobs::storage_activity()?)
        } else {
            None
        };
        let root = crate::linux_runtimes::store()?;
        let output = worker(&root, "inventory")
            .output()
            .map_err(|e| e.to_string())?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
        }
        let mut info: serde_json::Value =
            serde_json::from_slice(&output.stdout).map_err(|e| e.to_string())?;
        info["canMove"] = serde_json::json!(migration_allowed());
        Ok(info)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn migration_allowed() -> bool {
    !crate::linux_runtimes::staging() || std::env::var_os("XTUDIO_STAGING_RUNTIME_ROOT").is_some()
}

fn destination_for(path: &Path) -> Result<PathBuf, String> {
    if !path.is_absolute() {
        return Err("Choose an absolute destination.".into());
    }
    let parent = path
        .parent()
        .ok_or("Choose an absolute destination.")?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let destination = parent.join(path.file_name().ok_or("Choose a new folder name.")?);
    if crate::linux_runtimes::staging() {
        crate::linux_runtimes::check_isolated_storage(
            &destination,
            &crate::linux_runtimes::production_store()?,
        )?;
    }
    Ok(destination)
}

pub(crate) async fn move_in_app(
    app: tauri::AppHandle,
    destination: PathBuf,
) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !migration_allowed() {
            return Err(
                "Select an isolated staging runtime store before moving installations.".into(),
            );
        }
        let root = crate::linux_runtimes::store()?;
        let destination = destination_for(&destination)?;
        let _maintenance = crate::jobs::storage_maintenance()?;
        crate::audio_generation_session::shutdown();
        let lease = app.state::<DesktopLease>();
        let mut lease = lease.0.lock().map_err(|e| e.to_string())?;
        drop(lease.take());
        let output = worker(&root, "move").arg(&destination).output();
        // Reacquire the same logical-root lease on success and failure.
        *lease = Some(desktop_lease(&root)?);
        let output = output.map_err(|e| e.to_string())?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
        }
        serde_json::from_slice(&output.stdout).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn lifecycle_worker(root: &Path) -> Result<Command, String> {
    if !crate::linux_runtimes::automatic_storage_enabled() {
        return Err("Automatic storage maintenance is available only in the isolated staging store during validation.".into());
    }
    let mut command = Command::new("python3");
    command
        .args(["-B", "-c", LIFECYCLE, "--root"])
        .arg(root)
        .env(
            "XTUDIO_PRODUCTION_RUNTIME_ROOT",
            crate::linux_runtimes::production_store()?,
        );
    let uv = root.join("uv/0.9.10/uv-x86_64-unknown-linux-gnu/uv");
    if crate::linux_runtimes::validate_uv(&uv).is_ok() {
        command.arg("--uv").arg(uv);
    }
    Ok(command)
}

fn due(root: &Path) -> bool {
    root.is_dir()
        && (root.join("maintenance-request").is_file()
            || fs::metadata(root.join("last-maintenance"))
                .and_then(|m| m.modified())
                .ok()
                .and_then(|modified| SystemTime::now().duration_since(modified).ok())
                .is_none_or(|age| age >= Duration::from_secs(24 * 60 * 60)))
}

fn maintain_idle(app: &tauri::AppHandle, root: &Path) -> Result<(), String> {
    let mut command = lifecycle_worker(root)?;
    let _maintenance = crate::jobs::storage_maintenance()?;
    let state = app.state::<DesktopLease>();
    let mut lease = state.0.lock().map_err(|e| e.to_string())?;
    // The isolated worker needs the exclusive cross-process lease. Other
    // desktops keep their shared leases and cause cleanup to be deferred.
    drop(lease.take());
    let output = command.output();
    let file = OpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .truncate(false)
        .open(lock_path(root)?)
        .map_err(|e| e.to_string())?;
    file.lock_shared().map_err(|e| e.to_string())?;
    *lease = Some(file);
    let output = output.map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
    }
    let result: serde_json::Value =
        serde_json::from_slice(&output.stdout).map_err(|e| e.to_string())?;
    if let Some(message) = result["packageCache"].as_str() {
        eprintln!("Shared package cache: {message}");
    }
    if let Some(paths) = result["removed"].as_array() {
        if !paths.is_empty() {
            eprintln!("Reclaimed {} unused runtime storage entries.", paths.len());
        }
    }
    Ok(())
}

pub(crate) fn start_maintenance(app: tauri::AppHandle) {
    if !crate::linux_runtimes::automatic_storage_enabled() {
        return;
    }
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(10));
        let Ok(root) = crate::linux_runtimes::store() else {
            continue;
        };
        if !due(&root) {
            continue;
        }
        if let Err(error) = maintain_idle(&app, &root) {
            eprintln!("Runtime storage maintenance deferred: {error}");
        }
        std::thread::sleep(Duration::from_secs(20));
    });
}

// CLI runs before the desktop acquires its lease. It also provides the staging
// entry point for exercising the exact worker without starting GTK/WebKit.
pub(crate) fn cli() -> Option<Result<(), String>> {
    let action = std::env::args_os().skip(1).find_map(|arg| {
        let text = arg.to_str()?;
        if text == "--runtime-storage-info" {
            Some(("inventory", None))
        } else if text == "--runtime-storage-maintain" {
            Some(("maintain", None))
        } else {
            text.strip_prefix("--runtime-storage-move=")
                .map(|path| ("move", Some(PathBuf::from(path))))
        }
    })?;
    Some((|| {
        if action.0 == "move" && !migration_allowed() {
            return Err(
                "Select an isolated staging runtime store before moving installations.".into(),
            );
        }
        let root = crate::linux_runtimes::store()?;
        let mut command = if action.0 == "maintain" {
            lifecycle_worker(&root)?
        } else {
            worker(&root, action.0)
        };
        if let Some(target) = action.1 {
            command.arg(destination_for(&target)?);
        }
        let result = command.status().map_err(|e| e.to_string())?;
        if result.success() {
            Ok(())
        } else {
            Err("Runtime storage operation failed.".into())
        }
    })())
}
