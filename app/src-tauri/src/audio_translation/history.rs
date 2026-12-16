use super::*;
use std::time::UNIX_EPOCH;

static HISTORY_LOCK: Mutex<()> = Mutex::new(());
const DRAFT_MANIFEST: &str = "draft.json";
const DRAFT_AUDIO: &str = "source.wav";
const PROJECT_MANIFEST: &str = "translation.xtudio.json";

#[derive(Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum DraftStatus { Draft, Archived, Finished }

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DubDraft {
    source: String,
    prepared_path: Option<String>,
    duration: Option<f64>,
    output_name: String,
    engine: DubEngine,
    target_language: TargetLanguage,
    translated_language: TargetLanguage,
    cues: Vec<DubCue>,
    names: Vec<DubName>,
    voices: BTreeMap<String, String>,
    voices_confirmed: bool,
    approved: bool,
    names_dirty: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    dirty_name_cues: Option<Vec<String>>,
    tab: String,
    warning: String,
    previous_project: Option<String>,
}

#[derive(Deserialize, Serialize)]
struct DraftRecord {
    status: DraftStatus,
    updated_at: u64,
    draft: DubDraft,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DubHistoryItem {
    id: String,
    status: &'static str,
    label: String,
    detail: String,
    duration: Option<f64>,
    updated_at: u64,
}

fn draft_root() -> Result<PathBuf, String> {
    Ok(crate::audio_library::data_root()?.join("dub-drafts"))
}

fn draft_directory(root: &Path, id: &str) -> Result<PathBuf, String> {
    if id.len() != 36 || !id.bytes().enumerate().all(|(i, byte)| {
        if matches!(i, 8 | 13 | 18 | 23) { byte == b'-' } else { byte.is_ascii_hexdigit() }
    }) {
        return Err("Invalid translation draft ID.".into());
    }
    let directory = root.join(id);
    if directory.symlink_metadata().is_ok_and(|entry| !entry.is_dir()) {
        return Err("Invalid translation draft directory.".into());
    }
    Ok(directory)
}

fn save_record(directory: &Path, record: &DraftRecord) -> Result<(), String> {
    let staged = tempfile::NamedTempFile::new_in(directory).map_err(|error| error.to_string())?;
    let data = serde_json::to_vec(record).map_err(|error| error.to_string())?;
    if data.len() > 8 * 1024 * 1024 {
        return Err("The translation draft is too large to save.".into());
    }
    fs::write(staged.path(), data).map_err(|error| error.to_string())?;
    staged.persist(directory.join(DRAFT_MANIFEST)).map_err(|error| error.to_string())?;
    Ok(())
}

fn draft_item(id: String, record: &DraftRecord) -> DubHistoryItem {
    let draft = &record.draft;
    DubHistoryItem {
        id,
        status: match record.status { DraftStatus::Draft => "draft", DraftStatus::Archived => "archived", DraftStatus::Finished => "finished" },
        label: draft.output_name.clone(),
        detail: if draft.cues.is_empty() {
            format!("{} · Ready to process", draft.target_language.name())
        } else {
            format!("{} · {} speakers", draft.translated_language.name(), draft.voices.len())
        },
        duration: draft.duration,
        updated_at: record.updated_at,
    }
}

fn save_draft(root: &Path, id: &str, mut draft: DubDraft) -> Result<DubHistoryItem, String> {
    if draft.source.trim().is_empty() || draft.source.len() > 4096 ||
        draft.cues.len() > 900 || draft.names.len() > 2700 || draft.voices.len() > 16 ||
        draft.duration.is_some_and(|duration| !duration.is_finite() || !(0.1..=3600.0).contains(&duration)) ||
        draft.cues.iter().any(|cue| cue.source.len() > 4800 || cue.translation.len() > 3200) {
        return Err("Invalid translation draft.".into());
    }
    let directory = draft_directory(root, id)?;
    fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    let manifest = directory.join(DRAFT_MANIFEST);
    let status = if manifest.is_file() { json_file::<DraftRecord>(&manifest)?.status } else { DraftStatus::Draft };
    if status != DraftStatus::Draft {
        return Err("Restore this draft before making changes.".into());
    }
    if let Some(source) = draft.prepared_path.take() {
        let path = directory.join(DRAFT_AUDIO);
        if !path.is_file() {
            let source = Path::new(&source).canonicalize().map_err(|error| error.to_string())?;
            if !source.is_file() {
                return Err("The prepared source audio is missing.".into());
            }
            if fs::hard_link(&source, &path).is_err() {
                let staged = tempfile::NamedTempFile::new_in(&directory).map_err(|error| error.to_string())?;
                fs::copy(source, staged.path()).map_err(|error| error.to_string())?;
                staged.persist_noclobber(&path).map_err(|error| error.to_string())?;
            }
        }
        draft.prepared_path = Some(DRAFT_AUDIO.into());
    }
    draft.output_name = safe_output_filename(&draft.output_name, "translated_audio.wav");
    let record = DraftRecord { status, updated_at: crate::audio_library::timestamp(), draft };
    save_record(&directory, &record)?;
    Ok(draft_item(id.into(), &record))
}

#[tauri::command]
pub(crate) async fn save_dub_draft(id: String, draft: DubDraft) -> Result<DubHistoryItem, String> {
    jobs::spawn(None, move || {
        let _lock = HISTORY_LOCK.lock().map_err(|error| error.to_string())?;
        save_draft(&draft_root()?, &id, draft)
    }).await
}

#[tauri::command]
pub(crate) async fn open_dub_draft(id: String) -> Result<DubDraft, String> {
    jobs::spawn(None, move || {
        let directory = draft_directory(&draft_root()?, &id)?;
        let manifest = directory.join(DRAFT_MANIFEST);
        let record: DraftRecord = json_file(&manifest)?;
        if record.status != DraftStatus::Draft {
            return Err("Restore this draft before opening it.".into());
        }
        let mut draft = record.draft;
        if let Some(path) = &mut draft.prepared_path {
            *path = audio_generation::local_file(&manifest, path)?.to_string_lossy().into_owned();
        } else if !Path::new(&draft.source).is_file() {
            return Err("The draft’s source file is missing. Return it to its original location to continue.".into());
        }
        if draft.previous_project.as_ref().is_some_and(|path| open_project(Path::new(path)).is_err()) {
            draft.previous_project = None;
        }
        Ok(draft)
    }).await
}

#[tauri::command]
pub(crate) async fn set_dub_draft_status(id: String, status: DraftStatus) -> Result<DubHistoryItem, String> {
    jobs::spawn(None, move || {
        let _lock = HISTORY_LOCK.lock().map_err(|error| error.to_string())?;
        let directory = draft_directory(&draft_root()?, &id)?;
        let mut record: DraftRecord = json_file(&directory.join(DRAFT_MANIFEST))?;
        record.status = status;
        record.updated_at = crate::audio_library::timestamp();
        save_record(&directory, &record)?;
        Ok(draft_item(id, &record))
    }).await
}

fn delete_archived(root: &Path, id: &str) -> Result<(), String> {
    let directory = draft_directory(root, id)?;
    let record: DraftRecord = json_file(&directory.join(DRAFT_MANIFEST))?;
    if record.status != DraftStatus::Archived {
        return Err("Only archived drafts can be deleted.".into());
    }
    // Only the private draft directory is owned here. Never follow source or project paths.
    fs::remove_dir_all(directory).map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) async fn delete_archived_dub_draft(id: String) -> Result<(), String> {
    jobs::spawn(None, move || {
        let _lock = HISTORY_LOCK.lock().map_err(|error| error.to_string())?;
        delete_archived(&draft_root()?, &id)
    }).await
}

#[tauri::command]
pub(crate) async fn list_dub_history() -> Result<Vec<DubHistoryItem>, String> {
    jobs::spawn(None, move || {
        let root = draft_root()?;
        let mut items = Vec::new();
        if root.is_dir() {
            for entry in fs::read_dir(root).map_err(|error| error.to_string())?.take(1000).flatten() {
                if !entry.file_type().is_ok_and(|kind| kind.is_dir()) { continue; }
                let Ok(record) = json_file::<DraftRecord>(&entry.path().join(DRAFT_MANIFEST)) else { continue; };
                if record.status != DraftStatus::Finished {
                    items.push(draft_item(entry.file_name().to_string_lossy().into_owned(), &record));
                }
            }
        }
        let mut projects = BTreeSet::new();
        for path in crate::audio_library::remembered_projects()? {
            let path = PathBuf::from(path);
            if path.file_name().is_some_and(|name| name == PROJECT_MANIFEST) {
                if let Ok(path) = path.canonicalize() { projects.insert(path); }
            }
        }
        let directory = output_dir_for(OutputKind::Audio, "translation")?;
        for entry in fs::read_dir(directory).map_err(|error| error.to_string())?.take(1000).flatten() {
            if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                if let Ok(path) = entry.path().join(PROJECT_MANIFEST).canonicalize() { projects.insert(path); }
            }
        }
        for path in projects {
            let Ok(result) = open_project(&path) else { continue; };
            let updated_at = fs::metadata(&path).and_then(|metadata| metadata.modified()).ok()
                .and_then(|modified| modified.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |time| time.as_secs());
            items.push(DubHistoryItem {
                id: result.project_path,
                status: "dub",
                label: Path::new(&result.output_path).file_name().unwrap_or_default().to_string_lossy().into_owned(),
                detail: format!("{} · {} speakers", result.options.target_language.name(), result.options.voices.len()),
                duration: result.timing["duration"].as_f64().or(Some(result.options.duration)),
                updated_at,
            });
        }
        items.sort_by_key(|item| std::cmp::Reverse(item.updated_at));
        Ok(items)
    }).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn updates_draft_atomically_and_reuses_owned_source() {
        let root = tempfile::tempdir().unwrap();
        let id = "13a431ab-46a9-4bab-ac52-e191a8001234";
        let input = root.path().join("input.wav");
        fs::write(&input, b"recording").unwrap();
        let build = |approved| serde_json::from_value(serde_json::json!({
            "source": "input.wav", "preparedPath": input, "duration": 3,
            "outputName": "french.wav", "engine": "qwen", "targetLanguage": "fr", "translatedLanguage": "fr",
            "cues": [], "names": [{
                "word": "Lyon", "sourceWord": "Lyon", "cueId": "cue-1",
                "readings": ["lion"], "customReadings": ["lee-on"], "selected": "lion"
            }], "voices": {}, "voicesConfirmed": true, "approved": approved,
            "namesDirty": false, "tab": "transcript", "warning": ""
        })).unwrap();
        let item = save_draft(root.path(), id, build(false)).unwrap();
        assert_eq!(item.status, "draft");
        let directory = draft_directory(root.path(), id).unwrap();
        let legacy: DraftRecord = json_file(&directory.join(DRAFT_MANIFEST)).unwrap();
        assert!(legacy.draft.dirty_name_cues.is_none());
        assert!(delete_archived(root.path(), id).is_err());
        assert!(delete_archived(root.path(), "../foreign").is_err());
        let original = root.path().join("original.wav");
        fs::rename(&input, &original).unwrap();
        let mut updated: DubDraft = build(true);
        updated.dirty_name_cues = Some(vec!["cue-1".into()]);
        save_draft(root.path(), id, updated).unwrap();
        let record: DraftRecord = json_file(&directory.join(DRAFT_MANIFEST)).unwrap();
        assert!(record.draft.approved);
        assert_eq!(record.draft.dirty_name_cues.as_deref(), Some(["cue-1".to_string()].as_slice()));
        assert_eq!(record.draft.names[0].custom_readings, ["lee-on"]);
        assert_eq!(record.draft.names[0].selected.as_deref(), Some("lion"));
        assert_eq!(record.draft.prepared_path.as_deref(), Some(DRAFT_AUDIO));
        assert_eq!(fs::read(directory.join(DRAFT_AUDIO)).unwrap(), b"recording");
        let mut archived = record;
        archived.status = DraftStatus::Archived;
        save_record(&directory, &archived).unwrap();
        delete_archived(root.path(), id).unwrap();
        assert!(!directory.exists());
        assert_eq!(fs::read(original).unwrap(), b"recording");
    }
}
