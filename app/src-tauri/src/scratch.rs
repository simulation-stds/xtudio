use std::{
    fs::{self, File, OpenOptions, TryLockError},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

static INITIALIZE: Mutex<()> = Mutex::new(());

const MARKER: &str = ".xtudio-owned";
const LOCK: &str = ".lock";
const OWNERSHIP: &[u8] = b"Xtudio scratch v1\n";

pub(crate) struct Lease {
    path: PathBuf,
    _lock: File,
}

impl Lease {
    pub(crate) fn path(&self) -> &Path {
        &self.path
    }
}

fn configured_path(parent: &str) -> PathBuf {
    let name = if std::env::var_os("VIDEOMAXXING_STAGING_PROFILE").is_some() {
        "xtudio-staging-scratch"
    } else {
        "xtudio-scratch"
    };
    Path::new(parent).join(name)
}

pub(crate) fn configured() -> Result<Lease, String> {
    let settings = crate::get_app_settings()?;
    acquire(&configured_path(&settings.temp_folder))
}

pub(crate) fn guard_preview(preview: &Path) -> Result<Option<Lease>, String> {
    let Some(path) = preview.canonicalize().ok() else {
        return Ok(None);
    };
    let Some(root) = path.parent().and_then(Path::parent) else {
        return Ok(None);
    };
    if matches!(
        root.file_name().and_then(|name| name.to_str()),
        Some("xtudio-staging-scratch" | "xtudio-scratch")
    ) {
        return acquire(root).map(Some);
    }
    Ok(None)
}

pub(crate) fn clear_configured() -> Result<PathBuf, String> {
    let settings = crate::get_app_settings()?;
    let path = configured_path(&settings.temp_folder);
    let output = crate::workspace_root().join(&settings.default_download_folder);
    clear(&path, &output)?;
    Ok(path)
}

fn verify_ownership(path: &Path) -> Result<(), String> {
    let marker = path.join(MARKER);
    let is_dir = fs::symlink_metadata(path).is_ok_and(|metadata| metadata.is_dir());
    let is_marked = fs::symlink_metadata(&marker).is_ok_and(|metadata| metadata.is_file())
        && fs::read(&marker).is_ok_and(|bytes| bytes == OWNERSHIP);
    if is_dir && is_marked {
        Ok(())
    } else {
        Err(format!(
            "Xtudio does not own the scratch folder at {}.",
            path.display()
        ))
    }
}

fn open_lock(path: &Path) -> Result<File, String> {
    let lock = path.join(LOCK);
    match fs::symlink_metadata(&lock) {
        Ok(metadata) if !metadata.is_file() => return Err("Invalid scratch lock file.".into()),
        Ok(_) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => return Err(error.to_string()),
    }
    OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(lock)
        .map_err(|error| error.to_string())
}

fn lock_error(error: TryLockError) -> String {
    match error {
        TryLockError::WouldBlock => {
            "Temporary files are in use. Try again after processing finishes.".into()
        }
        TryLockError::Error(error) => error.to_string(),
    }
}

fn acquire(path: &Path) -> Result<Lease, String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let _initialize = INITIALIZE.lock().map_err(|error| error.to_string())?;
    match fs::create_dir(path) {
        Ok(()) => File::create_new(path.join(MARKER))
            .and_then(|mut marker| marker.write_all(OWNERSHIP))
            .map_err(|error| error.to_string())?,
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
        Err(error) => return Err(error.to_string()),
    }
    verify_ownership(path)?;
    let lock = open_lock(path)?;
    lock.try_lock_shared().map_err(lock_error)?;
    Ok(Lease {
        path: path.to_owned(),
        _lock: lock,
    })
}

fn clear(path: &Path, output: &Path) -> Result<(), String> {
    match fs::symlink_metadata(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.to_string()),
        Ok(_) => verify_ownership(path)?,
    }
    let root = path.canonicalize().map_err(|error| error.to_string())?;
    match output.canonicalize() {
        Ok(output) if output.starts_with(&root) => {
            return Err("The output folder is inside Xtudio’s scratch folder. Choose a different output location before clearing temporary files.".into());
        }
        Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error.to_string()),
        _ => {}
    }
    let lock = open_lock(&root)?;
    lock.try_lock().map_err(lock_error)?;
    for item in fs::read_dir(&root).map_err(|error| error.to_string())? {
        let item = item.map_err(|error| error.to_string())?;
        if item.file_name() == MARKER || item.file_name() == LOCK {
            continue;
        }
        let kind = item.file_type().map_err(|error| error.to_string())?;
        #[cfg(windows)]
        let directory_link = {
            use std::os::windows::fs::FileTypeExt;
            kind.is_symlink_dir()
        };
        #[cfg(not(windows))]
        let directory_link = false;
        let result = if kind.is_dir() {
            fs::remove_dir_all(item.path())
        } else if directory_link {
            fs::remove_dir(item.path())
        } else {
            fs::remove_file(item.path())
        };
        result.map_err(|error| format!("Couldn’t remove {}: {error}", item.path().display()))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_unowned_child_and_preserves_a_file_in_the_configured_parent() {
        let parent = tempfile::tempdir().unwrap();
        let personal = parent.path().join("keep.txt");
        fs::write(&personal, "keep").unwrap();
        let scratch = parent.path().join("xtudio-scratch");
        fs::create_dir(&scratch).unwrap();
        assert!(clear(&scratch, parent.path()).is_err());
        assert!(acquire(&scratch).is_err());
        assert!(personal.is_file());
    }

    #[test]
    fn clear_requires_an_idle_scratch_and_preserves_other_folders() {
        let parent = tempfile::tempdir().unwrap();
        let scratch = parent.path().join("xtudio-scratch");
        let output = parent.path().join("output");
        fs::create_dir(&output).unwrap();
        let personal = output.join("keep.txt");
        fs::write(&personal, "keep").unwrap();
        let lease = acquire(&scratch).unwrap();
        let preview = lease.path().join("preview.png");
        fs::write(&preview, "preview").unwrap();
        assert!(clear(&scratch, &output).unwrap_err().contains("in use"));
        assert!(preview.is_file());
        drop(lease);
        assert!(clear(&scratch, &scratch).is_err());
        #[cfg(unix)]
        std::os::unix::fs::symlink(&output, scratch.join("external")).unwrap();
        clear(&scratch, &output).unwrap();
        assert!(!preview.exists());
        assert!(personal.is_file());
        assert!(acquire(&scratch).is_ok());
    }
}
