use std::{
    fs, io,
    path::{Path, PathBuf},
};

pub(crate) fn candidate(path: &Path, index: usize) -> PathBuf {
    if index == 0 {
        return path.to_owned();
    }
    let mut name = path.file_stem().unwrap_or_default().to_os_string();
    name.push(format!("_{index:03}"));
    if let Some(extension) = path.extension() {
        name.push(".");
        name.push(extension);
    }
    path.with_file_name(name)
}

pub(crate) struct ExportFile {
    destination: PathBuf,
    staged: tempfile::NamedTempFile,
}

impl ExportFile {
    pub(crate) fn new(destination: PathBuf) -> Result<Self, String> {
        let staged = tempfile::Builder::new()
            .prefix(".xtudio-export-")
            .suffix(
                destination
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .map(|ext| format!(".{ext}"))
                    .as_deref()
                    .unwrap_or(""),
            )
            .tempfile_in(destination.parent().ok_or("Missing output folder.")?)
            .map_err(|error| error.to_string())?;
        Ok(Self {
            destination,
            staged,
        })
    }

    pub(crate) fn path(&self) -> &Path {
        self.staged.path()
    }

    pub(crate) fn write(&mut self, data: &[u8]) -> Result<(), String> {
        use io::Write;
        self.staged
            .write_all(data)
            .map_err(|error| error.to_string())
    }

    pub(crate) fn finish(self) -> Result<PathBuf, String> {
        if fs::metadata(self.path())
            .map_err(|error| error.to_string())?
            .len()
            == 0
        {
            return Err("The job did not create an output file.".into());
        }
        self.persist()
    }

    fn persist(self) -> Result<PathBuf, String> {
        use io::ErrorKind::AlreadyExists;
        let mut staged = self.staged;
        for index in 0.. {
            let path = candidate(&self.destination, index);
            match staged.persist_noclobber(&path) {
                Ok(_) => return Ok(path),
                Err(error) if error.error.kind() == AlreadyExists => staged = error.file,
                Err(error) => {
                    return Err(format!(
                        "Could not save {}: {}",
                        path.display(),
                        error.error
                    ))
                }
            }
        }
        unreachable!()
    }
}

pub(crate) fn copy(source: &Path, destination: PathBuf) -> Result<PathBuf, String> {
    let output = ExportFile::new(destination)?;
    fs::copy(source, output.path()).map_err(|error| error.to_string())?;
    output.finish()
}

pub(crate) fn write(destination: PathBuf, data: &[u8]) -> Result<PathBuf, String> {
    let mut output = ExportFile::new(destination)?;
    output.write(data)?;
    output.persist()
}

pub(crate) fn publish_pair(
    staged: &Path,
    destination: &Path,
    sidecar_extension: &str,
    text: &[u8],
) -> Result<PathBuf, String> {
    let mut staged =
        tempfile::TempPath::try_from_path(staged).map_err(|error| error.to_string())?;
    for index in 0.. {
        let video = candidate(destination, index);
        let sidecar = video.with_extension(sidecar_extension);
        if video.exists() || sidecar.exists() {
            continue;
        }
        let mut file = ExportFile::new(sidecar.clone())?;
        file.write(text)?;
        match file.staged.persist_noclobber(&sidecar) {
            Ok(_) => {}
            Err(error) if error.error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error.error.to_string()),
        }
        match staged.persist_noclobber(&video) {
            Ok(()) => return Ok(video),
            Err(error) => {
                fs::remove_file(sidecar).map_err(|error| error.to_string())?;
                if error.error.kind() != io::ErrorKind::AlreadyExists {
                    return Err(error.error.to_string());
                }
                staged = error.path;
            }
        }
    }
    unreachable!()
}

pub(crate) fn publish_folder(staged: &Path, destination: &Path) -> Result<PathBuf, String> {
    for index in 0.. {
        let folder = if index == 0 {
            destination.to_path_buf()
        } else {
            let mut name = destination.file_name().unwrap_or_default().to_os_string();
            name.push(format!("_{index:03}"));
            destination.with_file_name(name)
        };
        match fs::create_dir(&folder) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error.to_string()),
        }
        let result = (|| -> io::Result<()> {
            for entry in fs::read_dir(staged)? {
                let entry = entry?;
                fs::rename(entry.path(), folder.join(entry.file_name()))?;
            }
            Ok(())
        })();
        if let Err(error) = result {
            let _ = fs::remove_dir_all(&folder);
            return Err(error.to_string());
        }
        return Ok(folder);
    }
    unreachable!()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_keep_a_matching_suffix_and_preserve_existing_files() {
        let root = tempfile::tempdir().unwrap();
        let name = root.path().join("song.v2");
        fs::create_dir(&name).unwrap();
        fs::write(name.join("dialogue.wav"), b"original").unwrap();
        let staged = root.path().join(".staged");
        fs::create_dir(&staged).unwrap();
        fs::write(staged.join("dialogue.wav"), b"second").unwrap();
        let folder = publish_folder(&staged, &name).unwrap();
        assert_eq!(folder.file_name().unwrap(), "song.v2_001");
        assert_eq!(fs::read(folder.join("dialogue.wav")).unwrap(), b"second");
        assert_eq!(fs::read(name.join("dialogue.wav")).unwrap(), b"original");

        let video = root.path().join("clip.mp4");
        fs::write(video.with_extension("srt"), b"old subtitles").unwrap();
        let encoded = staged.join("output.mp4");
        fs::write(&encoded, b"video").unwrap();
        let saved = publish_pair(&encoded, &video, "srt", b"new subtitles").unwrap();
        assert_eq!(saved.file_name().unwrap(), "clip_001.mp4");
        assert_eq!(
            fs::read(saved.with_extension("srt")).unwrap(),
            b"new subtitles"
        );
        assert_eq!(
            fs::read(video.with_extension("srt")).unwrap(),
            b"old subtitles"
        );
    }

    #[test]
    fn concurrent_exports_preserve_data_and_number_names() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("clip.v2.mp4");
        fs::write(&path, "original").unwrap();
        std::thread::scope(|scope| {
            let a = scope.spawn(|| write(path.clone(), b"first").unwrap());
            let b = scope.spawn(|| write(path.clone(), b"second").unwrap());
            let mut names = [a.join().unwrap(), b.join().unwrap()];
            names.sort();
            assert_eq!(
                names,
                [
                    root.path().join("clip.v2_001.mp4"),
                    root.path().join("clip.v2_002.mp4")
                ]
            );
            let mut data = names.map(|file| fs::read_to_string(file).unwrap());
            data.sort();
            assert_eq!(data, ["first", "second"]);
        });
        assert_eq!(fs::read_to_string(path).unwrap(), "original");
    }
}
