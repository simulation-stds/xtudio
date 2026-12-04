use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions, TryLockError},
    io::{self, Write},
    path::{Path, PathBuf},
};

pub(crate) fn default_folder() -> PathBuf {
    let root = crate::workspace_root().join("preview-cache");
    if staging() {
        root.join("staging")
    } else {
        root
    }
}

fn staging() -> bool {
    std::env::var_os("VIDEOMAXXING_STAGING_PROFILE").is_some()
}

pub(crate) fn root(folder: &Path) -> PathBuf {
    folder.join(if staging() {
        "xtudio-staging-thumbnails-v1"
    } else {
        "xtudio-thumbnails-v1"
    })
}

fn is_directory(root: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(root) {
        Ok(metadata) if metadata.is_dir() => Ok(true),
        Ok(_) => Err(io::Error::other(
            "The Xtudio thumbnail directory must be a regular directory.",
        )),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

fn open_lock(root: &Path) -> io::Result<File> {
    let path = root.join(".lock");
    match fs::symlink_metadata(&path) {
        Ok(metadata) if !metadata.is_file() => {
            return Err(io::Error::other("Invalid preview cache lock file."));
        }
        Ok(_) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)
}

pub(crate) struct Cache {
    root: PathBuf,
    _lock: File,
}

impl Cache {
    pub(crate) fn open(root: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(&root)?;
        is_directory(&root)?;
        let lock = open_lock(&root)?;
        lock.lock()?;
        Ok(Self { root, _lock: lock })
    }

    pub(crate) fn thumbnail(
        &self,
        source_key: &Sha256,
        time: f64,
        generate: impl FnOnce(&Path) -> Result<(), String>,
    ) -> Result<Vec<u8>, String> {
        let mut key = source_key.clone();
        key.update(format!("{time:.3}"));
        let path = self.root.join(format!("thumb-{:x}.jpg", key.finalize()));
        match fs::symlink_metadata(&path) {
            Ok(metadata) if metadata.is_file() => {
                if let Ok(bytes) = fs::read(&path) {
                    if valid_jpeg(&bytes) {
                        return Ok(bytes);
                    }
                }
            }
            Ok(_) => return Err("Invalid cached thumbnail file.".into()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.to_string()),
        }

        // FFmpeg must start with an absent output for its seek fallback.
        let temp = tempfile::tempdir().map_err(|error| error.to_string())?;
        let output = temp.path().join("thumbnail.jpg");
        generate(&output)?;
        let bytes = fs::read(output).map_err(|error| error.to_string())?;
        if !valid_jpeg(&bytes) {
            return Err("FFmpeg did not produce a complete thumbnail.".into());
        }
        let mut pending = tempfile::Builder::new()
            .prefix(".thumb-pending-")
            .tempfile_in(&self.root)
            .map_err(|error| error.to_string())?;
        pending
            .write_all(&bytes)
            .map_err(|error| error.to_string())?;
        pending.persist(path).map_err(|error| error.to_string())?;
        Ok(bytes)
    }
}

pub(crate) fn source_key(path: &Path) -> io::Result<Sha256> {
    let path = path.canonicalize()?;
    let metadata = fs::metadata(&path)?;
    let mut key = Sha256::new();
    key.update(metadata.len().to_le_bytes());
    key.update(format!("{:?}", metadata.modified().ok()));
    key.update(path.as_os_str().as_encoded_bytes());
    key.update([0]);
    Ok(key)
}

fn valid_jpeg(bytes: &[u8]) -> bool {
    bytes.len() > 4 && bytes.starts_with(&[0xff, 0xd8]) && bytes.ends_with(&[0xff, 0xd9])
}

fn owned_file(name: &str) -> bool {
    if let Some(key) = name
        .strip_prefix("thumb-")
        .and_then(|name| name.strip_suffix(".jpg"))
    {
        return key.len() == 64
            && key
                .bytes()
                .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'));
    }
    name.strip_prefix(".thumb-pending-").is_some_and(|suffix| {
        suffix.len() == 6 && suffix.bytes().all(|byte| byte.is_ascii_alphanumeric())
    })
}

fn visit_files(root: &Path, mut visit: impl FnMut(&Path, u64) -> io::Result<()>) -> io::Result<()> {
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        if !entry.file_name().to_str().is_some_and(owned_file) {
            continue;
        }
        match fs::symlink_metadata(entry.path()) {
            Ok(metadata) if metadata.is_file() => visit(&entry.path(), metadata.len())?,
            Ok(_) => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(error),
        }
    }
    Ok(())
}

pub(crate) fn size(root: &Path) -> io::Result<u64> {
    let mut bytes = 0u64;
    if is_directory(root)? {
        visit_files(root, |_, len| {
            bytes = bytes.saturating_add(len);
            Ok(())
        })?;
    }
    Ok(bytes)
}

pub(crate) fn clear(root: &Path) -> Result<(), String> {
    if !is_directory(root).map_err(|error| error.to_string())? {
        return Ok(());
    }
    let lock = open_lock(root).map_err(|error| error.to_string())?;
    lock.try_lock().map_err(|error| match error {
        TryLockError::WouldBlock => {
            "The preview cache is in use. Try again after thumbnails finish loading.".into()
        }
        TryLockError::Error(error) => error.to_string(),
    })?;
    visit_files(root, |path, _| fs::remove_file(path)).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const JPEG: &[u8] = &[0xff, 0xd8, 0x01, 0xff, 0xd9];

    #[test]
    fn reopens_cached_frames_and_distinguishes_source_versions_and_times() {
        let parent = tempfile::tempdir().unwrap();
        let source = parent.path().join("clip.mp4");
        let root = parent.path().join("thumbs");
        fs::write(&source, b"first").unwrap();
        let first = source_key(&source).unwrap();
        let render = |path: &Path| fs::write(path, JPEG).map_err(|error| error.to_string());

        assert_eq!(size(&root).unwrap(), 0);
        assert!(!root.exists());
        Cache::open(root.clone())
            .unwrap()
            .thumbnail(&first, 1.0, render)
            .unwrap();
        let reopened = Cache::open(root.clone()).unwrap();
        assert_eq!(
            reopened
                .thumbnail(&first, 1.0, |_| panic!("cache miss"))
                .unwrap(),
            JPEG
        );
        reopened.thumbnail(&first, 2.0, render).unwrap();

        fs::write(&source, b"replacement").unwrap();
        let replacement = source_key(&source).unwrap();
        reopened.thumbnail(&replacement, 1.0, render).unwrap();
        assert_eq!(size(&root).unwrap(), 3 * JPEG.len() as u64);
    }

    #[test]
    fn clear_rejects_an_active_cache_and_preserves_unrelated_files() {
        let parent = tempfile::tempdir().unwrap();
        let root = parent.path().join("thumbs");
        let output = parent.path().join("export.jpg");
        let cache = Cache::open(root.clone()).unwrap();
        cache
            .thumbnail(&Sha256::new(), 0.0, |path| {
                fs::write(path, JPEG).map_err(|error| error.to_string())
            })
            .unwrap();
        fs::write(&output, JPEG).unwrap();
        fs::write(root.join("keep.jpg"), JPEG).unwrap();
        #[cfg(unix)]
        {
            let link = root.join(format!("thumb-{}.jpg", "0".repeat(64)));
            std::os::unix::fs::symlink(&output, link).unwrap();
        }
        assert_eq!(size(&root).unwrap(), JPEG.len() as u64);
        assert!(clear(&root).unwrap_err().contains("in use"));
        drop(cache);
        clear(&root).unwrap();
        assert_eq!(size(&root).unwrap(), 0);
        assert!(root.join("keep.jpg").is_file());
        assert!(output.is_file());
    }
}
