//! Profile-local saved voice references and generated-audio history.
use crate::{audio_generation, exports};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::Manager;
static INDEX_LOCK: Mutex<()> = Mutex::new(());
fn data_root() -> Result<PathBuf, String> {
    #[cfg(target_os = "linux")]
    {
        crate::linux_runtimes::profile_data("audio-library", "v1")
    }
    #[cfg(not(target_os = "linux"))]
    {
        Ok(crate::workspace_root().join("temp/audio-library"))
    }
}
fn timestamp() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SavedVoice {
    id: String,
    name: String,
    kind: String,
    path: String,
    transcript: String,
    language: String,
    duration: f64,
    created_at: u64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AudioSource {
    path: String,
    duration: f64,
}
#[tauri::command]
pub(crate) async fn inspect_audio_source(app: tauri::AppHandle, path: String) -> Result<AudioSource, String> {
    crate::jobs::spawn(None, move || {
        let info = crate::probe_audio(path.clone())?;
        if !info.duration.is_finite() || info.duration <= 0.0 {
            return Err("Choose a recording containing audio.".into());
        }
        app.asset_protocol_scope().allow_file(Path::new(&path)).map_err(|e| e.to_string())?;
        Ok(AudioSource {
            path,
            duration: info.duration,
        })
    })
    .await
}
fn read_voice(app: &tauri::AppHandle, folder: &Path) -> Result<SavedVoice, String> {
    let file = fs::File::open(folder.join("voice.json")).map_err(|e| e.to_string())?;
    let mut voice: SavedVoice =
        serde_json::from_reader(file.take(32 * 1024)).map_err(|e| e.to_string())?;
    if voice.name.trim().is_empty()
        || voice.name.chars().count() > 80
        || !["cloned", "created"].contains(&voice.kind.as_str())
    {
        return Err("Invalid saved voice.".into());
    }
    let path = audio_generation::local_file(&folder.join("voice.json"), &voice.path)?;
    app.asset_protocol_scope()
        .allow_file(&path)
        .map_err(|e| e.to_string())?;
    voice.path = path.display().to_string();
    voice.id = folder
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();
    Ok(voice)
}
#[tauri::command]
pub(crate) async fn list_saved_audio_voices(
    app: tauri::AppHandle,
) -> Result<Vec<SavedVoice>, String> {
    crate::jobs::spawn(None, move || {
        let root = data_root()?.join("voices");
        if !root.exists() {
            return Ok(vec![]);
        }
        let mut voices = vec![];
        for entry in fs::read_dir(root)
            .map_err(|e| e.to_string())?
            .take(500)
            .flatten()
        {
            if entry.file_type().is_ok_and(|t| t.is_dir()) {
                if let Ok(v) = read_voice(&app, &entry.path()) {
                    voices.push(v);
                }
            }
        }
        voices.sort_by_key(|v| std::cmp::Reverse(v.created_at));
        Ok(voices)
    })
    .await
}
#[tauri::command]
pub(crate) async fn save_audio_voice(
    app: tauri::AppHandle,
    path: String,
    name: String,
    kind: String,
    transcript: String,
    language: String,
) -> Result<SavedVoice, String> {
    crate::jobs::spawn(None,move||{
        let name=name.trim().to_string(); if name.is_empty() || name.chars().count()>80 || transcript.len()>16000 || language.len()>100 || !["cloned","created"].contains(&kind.as_str()){return Err("Enter a voice name of 1–80 characters.".into());}
        let info=crate::probe_audio(path.clone())?;if !(0.5..=30.0).contains(&info.duration){return Err("Save a reference between 0.5 and 30 seconds. Trim a longer recording before saving the voice.".into());}
        let root=data_root()?.join("voices");fs::create_dir_all(&root).map_err(|e|e.to_string())?;
        let scratch=tempfile::tempdir_in(&root).map_err(|e|e.to_string())?;
        let ffmpeg=crate::find_tool("ffmpeg").ok_or("FFmpeg is required to save voice references.")?;
        let result=Command::new(ffmpeg).args(["-nostdin","-v","error","-i"]).arg(path).args(["-vn","-ar","24000","-ac","1","-c:a","pcm_s16le"]).arg(scratch.path().join("reference.wav")).output().map_err(|e|e.to_string())?;
        if !result.status.success(){return Err(format!("Could not save voice reference: {}",String::from_utf8_lossy(&result.stderr)));}
        audio_generation::verify_wav(&scratch.path().join("reference.wav"))?;
        let voice=SavedVoice{id:String::new(),name,kind,path:"reference.wav".into(),transcript,language,duration:info.duration,created_at:timestamp()};
        fs::write(scratch.path().join("voice.json"),serde_json::to_vec_pretty(&voice).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
        let destination=exports::publish_folder(scratch.path(),&root.join(format!("voice-{}",voice.created_at)))?;
        read_voice(&app,&destination)
    }).await
}
pub(crate) fn remember_project(path: &str) -> Result<(), String> {
    let path = Path::new(path)
        .canonicalize()
        .map_err(|e| e.to_string())?
        .display()
        .to_string();
    let _guard = INDEX_LOCK.lock().map_err(|e| e.to_string())?;
    let root = data_root()?;
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let index = root.join("generated.json");
    let mut paths: Vec<String> = fs::read(&index)
        .ok()
        .filter(|v| v.len() < 2 * 1024 * 1024)
        .and_then(|v| serde_json::from_slice(&v).ok())
        .unwrap_or_default();
    paths.retain(|p| p != &path);
    paths.insert(0, path);
    paths.truncate(1000);
    let temp = tempfile::NamedTempFile::new_in(&root).map_err(|e| e.to_string())?;
    fs::write(
        temp.path(),
        serde_json::to_vec(&paths).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    temp.persist(&index).map_err(|e| e.to_string())?;
    Ok(())
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LibraryAudio {
    path: String,
    project_path: String,
    take: usize,
    variations: usize,
    label: String,
    prompt: String,
    duration: f64,
    created_at: u64,
}
#[tauri::command]
pub(crate) async fn list_generated_audio(
    app: tauri::AppHandle,
    category: String,
) -> Result<Vec<LibraryAudio>, String> {
    crate::jobs::spawn(None, move || {
        if !["voice", "sound-effects"].contains(&category.as_str()) {
            return Err("Unknown audio library category.".into());
        }
        let index = data_root()?.join("generated.json");
        let mut paths: Vec<String> = fs::read(index)
            .ok()
            .filter(|v| v.len() < 2 * 1024 * 1024)
            .and_then(|v| serde_json::from_slice(&v).ok())
            .unwrap_or_default();
        let directory = crate::output_dir_for(crate::OutputKind::Audio, &category)?;
        for entry in fs::read_dir(directory)
            .map_err(|e| e.to_string())?
            .take(1000)
            .flatten()
        {
            if entry.file_type().is_ok_and(|t| t.is_dir()) {
                let path = entry.path().join("project.audio-generation.json");
                if path.is_file() {
                    paths.push(path.display().to_string());
                }
            }
        }
        paths = paths
            .into_iter()
            .filter_map(|path| {
                Path::new(&path)
                    .canonicalize()
                    .ok()
                    .map(|p| p.display().to_string())
            })
            .collect();
        paths.sort();
        paths.dedup();
        paths.sort_by_key(|path| {
            std::cmp::Reverse(fs::metadata(path).and_then(|m| m.modified()).ok())
        });
        let mut result = vec![];
        for path in paths {
            if result.len() >= 200 {
                break;
            }
            let Ok(project) = audio_generation::load_project(&app, Path::new(&path)) else {
                continue;
            };
            if (project.options.model == "stable_audio") != (category == "sound-effects") {
                continue;
            }
            let date = fs::metadata(&path)
                .and_then(|m| m.modified())
                .ok()
                .and_then(|d| d.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            for (take, audio) in project.outputs.iter().enumerate().take(1) {
                if let Ok(info) = crate::probe_audio(audio.path.clone()) {
                    result.push(LibraryAudio {
                        path: audio.path.clone(),
                        project_path: path.clone(),
                        take,
                        variations: project.outputs.len(),
                        label: project.options.output_name.clone(),
                        prompt: project.options.prompt.clone(),
                        duration: info.duration,
                        created_at: date,
                    });
                }
            }
        }
        result.sort_by_key(|v| std::cmp::Reverse(v.created_at));
        result.truncate(200);
        Ok(result)
    })
    .await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn voice_manifest_cannot_escape_folder() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("voice.json");
        assert!(audio_generation::local_file(&path, "../reference.wav").is_err());
    }
}
