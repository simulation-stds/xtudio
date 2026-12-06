//! Portable audio comparisons: adjacent WAVs, independently enabled tracks and playback settings.
use crate::{audio_generation, exports};
use serde::{Deserialize, Serialize};
use std::{fs, io::Read, path::Path};
use tauri::Manager;

#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Slot {
    A,
    B,
    Reference,
}
#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct Source {
    slot: Slot,
    label: String,
    path: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InspectedSource {
    path: String,
    label: String,
    duration: f64,
    sample_rate: u64,
    channels: u64,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Project {
    version: u32,
    kind: String,
    sources: Vec<Source>,
    enabled: Vec<Slot>,
    speed: f64,
    #[serde(default)]
    loop_playback: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OpenedSource {
    slot: Slot,
    #[serde(flatten)]
    audio: InspectedSource,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Comparison {
    sources: Vec<OpenedSource>,
    enabled: Vec<Slot>,
    speed: f64,
    loop_playback: bool,
    project_path: String,
}

fn inspect(app: &tauri::AppHandle, path: &Path) -> Result<InspectedSource, String> {
    let path = path.canonicalize().map_err(|e| e.to_string())?;
    audio_generation::verify_wav(&path)?;
    let info = crate::probe_audio(path.display().to_string())?;
    if !info.duration.is_finite() || info.duration <= 0.0 {
        return Err("Choose a WAV containing audio.".into());
    }
    app.asset_protocol_scope()
        .allow_file(&path)
        .map_err(|e| e.to_string())?;
    Ok(InspectedSource {
        label: path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string(),
        path: path.display().to_string(),
        duration: info.duration,
        sample_rate: info.sample_rate,
        channels: info.channels,
    })
}
#[tauri::command]
pub(crate) async fn inspect_audio_comparison_source(
    app: tauri::AppHandle,
    path: String,
) -> Result<InspectedSource, String> {
    crate::jobs::spawn(None, move || inspect(&app, Path::new(&path))).await
}
fn validate(p: &Project) -> Result<(), String> {
    if p.version != 1
        || p.kind != "audio-comparison"
        || !(2..=3).contains(&p.sources.len())
        || p.enabled.len() > 3
        || ![0.5, 0.75, 1.0, 1.25, 1.5, 2.0].contains(&p.speed)
    {
        return Err("Unsupported audio comparison project.".into());
    }
    for (i, s) in p.sources.iter().enumerate() {
        if s.label.chars().count() > 200 || p.sources[..i].iter().any(|other| other.slot == s.slot)
        {
            return Err("Invalid comparison tracks.".into());
        }
    }
    if !p.sources.iter().any(|s| s.slot == Slot::A)
        || !p.sources.iter().any(|s| s.slot == Slot::B)
        || p.enabled.iter().enumerate().any(|(i, slot)| {
            p.enabled[..i].contains(slot) || !p.sources.iter().any(|s| s.slot == *slot)
        })
    {
        return Err("Choose sources A and B before saving a comparison.".into());
    }
    Ok(())
}
fn read(path: &Path) -> Result<Project, String> {
    let f = fs::File::open(path).map_err(|e| e.to_string())?;
    let p: Project = serde_json::from_reader(f.take(128 * 1024))
        .map_err(|e| format!("Invalid audio comparison project: {e}"))?;
    validate(&p)?;
    for s in &p.sources {
        audio_generation::local_file(path, &s.path)?;
    }
    Ok(p)
}
fn opened(app: &tauri::AppHandle, path: &Path, p: Project) -> Result<Comparison, String> {
    let mut sources = Vec::new();
    for s in p.sources {
        let file = audio_generation::local_file(path, &s.path)?;
        let mut audio = inspect(app, &file)?;
        audio.label = s.label;
        sources.push(OpenedSource {
            slot: s.slot,
            audio,
        });
    }
    Ok(Comparison {
        sources,
        enabled: p.enabled,
        speed: p.speed,
        loop_playback: p.loop_playback,
        project_path: path.display().to_string(),
    })
}
#[tauri::command]
pub(crate) async fn open_audio_comparison_project(
    app: tauri::AppHandle,
    path: String,
) -> Result<Comparison, String> {
    crate::jobs::spawn(None, move || {
        let path = Path::new(&path);
        opened(&app, path, read(path)?)
    })
    .await
}
#[tauri::command]
pub(crate) async fn save_audio_comparison_project(
    app: tauri::AppHandle,
    sources: Vec<Source>,
    enabled: Vec<Slot>,
    speed: f64,
    loop_playback: bool,
    directory: String,
) -> Result<Comparison, String> {
    crate::jobs::spawn(None, move || {
        let mut project = Project {
            version: 1,
            kind: "audio-comparison".into(),
            sources,
            enabled,
            speed,
            loop_playback,
        };
        validate(&project)?;
        let directory = Path::new(&directory);
        if !directory.is_dir() {
            return Err("Choose an existing folder for the comparison.".into());
        }
        let scratch = tempfile::tempdir_in(directory).map_err(|e| e.to_string())?;
        for s in &mut project.sources {
            inspect(&app, Path::new(&s.path))?;
            let name = match s.slot {
                Slot::A => "source-a.wav",
                Slot::B => "source-b.wav",
                Slot::Reference => "reference.wav",
            };
            fs::copy(&s.path, scratch.path().join(name)).map_err(|e| e.to_string())?;
            s.path = name.into();
        }
        fs::write(
            scratch.path().join("project.audio-comparison.json"),
            serde_json::to_vec_pretty(&project).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        let folder = exports::publish_folder(scratch.path(), &directory.join("audio-comparison"))?;
        let path = folder.join("project.audio-comparison.json");
        opened(&app, &path, read(&path)?)
    })
    .await
}
#[cfg(test)]
mod tests {
    use super::*;
    fn project() -> Project {
        Project {
            version: 1,
            kind: "audio-comparison".into(),
            sources: vec![
                Source {
                    slot: Slot::A,
                    label: "A".into(),
                    path: "a.wav".into(),
                },
                Source {
                    slot: Slot::B,
                    label: "B".into(),
                    path: "b.wav".into(),
                },
            ],
            enabled: vec![Slot::A, Slot::B],
            speed: 1.0,
            loop_playback: false,
        }
    }
    #[test]
    fn validates_independent_tracks_and_rejects_duplicate_slots() {
        let mut p = project();
        assert!(validate(&p).is_ok());
        p.enabled.clear();
        assert!(validate(&p).is_ok());
        p.sources[1].slot = Slot::A;
        assert!(validate(&p).is_err());
    }
    #[test]
    fn rejects_unsupported_speed_and_missing_enabled_sources() {
        let mut p = project();
        p.speed = f64::NAN;
        assert!(validate(&p).is_err());
        p.speed = 1.0;
        p.enabled.push(Slot::Reference);
        assert!(validate(&p).is_err());
    }
    #[test]
    fn refuses_traversal_in_portable_projects() {
        let folder = tempfile::tempdir().unwrap();
        let mut p = project();
        p.sources[0].path = "../outside.wav".into();
        let path = folder.path().join("project.json");
        fs::write(&path, serde_json::to_vec(&p).unwrap()).unwrap();
        assert!(read(&path).is_err());
    }
}
