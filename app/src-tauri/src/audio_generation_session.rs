//! One Qwen process per app. Tool changes release idle models; active jobs finish first.
use crate::{emit_progress_detail, jobs, CANCEL_UPSCALE};
use serde::Serialize;
use std::{
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{mpsc, Arc, LazyLock, Mutex},
    time::{Duration, Instant},
};

const SCRIPT: &str = include_str!("audio_generation_session.py");
const MARKER: &str = "XTUDIO_AUDIO_SESSION ";
static STATE: LazyLock<Mutex<State>> = LazyLock::new(|| Mutex::new(State::default()));
#[derive(Default)]
struct State {
    desired: Option<String>,
    worker: Option<Arc<Worker>>,
    active: bool,
}
struct Worker {
    model: String,
    root: PathBuf,
    child: Mutex<Child>,
    input: Mutex<ChildStdin>,
    lines: Mutex<mpsc::Receiver<String>>,
}
impl Worker {
    fn stop(&self) {
        if let Ok(mut child) = self.child.lock() {
            // Reap exited workers without signalling a potentially reused process group.
            if child.try_wait().ok().flatten().is_none() {
                jobs::stop_process(&mut child);
            }
        }
    }
    fn alive(&self) -> bool {
        self.child
            .lock()
            .is_ok_and(|mut c| matches!(c.try_wait(), Ok(None)))
    }
}
impl Drop for Worker {
    fn drop(&mut self) {
        self.stop();
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SessionStatus {
    model: Option<String>,
    pid: Option<u32>,
    busy: bool,
}
#[tauri::command]
pub(crate) fn set_audio_generation_context(model: Option<String>) -> Result<SessionStatus, String> {
    if model.as_deref().is_some_and(|m| {
        ![
            "qwen_06",
            "qwen_17",
            "qwen_clone_06",
            "qwen_clone_17",
            "qwen_design",
        ]
        .contains(&m)
    }) {
        return Err("Unknown Qwen model.".into());
    }
    let mut state = STATE.lock().map_err(|e| e.to_string())?;
    state.desired = model;
    if !state.active
        && state
            .worker
            .as_ref()
            .is_some_and(|w| state.desired.as_deref() != Some(&w.model))
    {
        if let Some(worker) = state.worker.take() {
            worker.stop();
        }
    }
    Ok(status(&state))
}
fn status(state: &State) -> SessionStatus {
    let worker = state.worker.as_ref().filter(|w| w.alive());
    SessionStatus {
        model: worker.map(|w| w.model.clone()),
        pid: worker.and_then(|w| w.child.lock().ok().map(|c| c.id())),
        busy: state.active,
    }
}
#[tauri::command]
pub(crate) fn audio_generation_session_status() -> Result<SessionStatus, String> {
    let state = STATE.lock().map_err(|e| e.to_string())?;
    Ok(status(&state))
}
pub(crate) fn shutdown() {
    if let Ok(mut state) = STATE.lock() {
        // Releasing GPU ownership must not overwrite a newer frontend tool choice.
        if let Some(worker) = state.worker.take() {
            worker.stop();
        }
    }
}
pub(crate) fn invalidate(model: &str) {
    if let Ok(mut state) = STATE.lock() {
        if state.worker.as_ref().is_some_and(|w| w.model == model) {
            if let Some(worker) = state.worker.take() {
                worker.stop();
            }
        }
    }
}
fn spawn(root: &Path, model: &str) -> Result<Arc<Worker>, String> {
    use sha2::{Digest, Sha256};
    let key = format!("{:x}", Sha256::digest(SCRIPT));
    let folder = crate::linux_runtimes::profile_data("audio-session-worker", &key)?;
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let script = folder.join("runner.py");
    if !script.is_file() {
        let tmp = tempfile::NamedTempFile::new_in(&folder).map_err(|e| e.to_string())?;
        std::fs::write(tmp.path(), SCRIPT).map_err(|e| e.to_string())?;
        tmp.persist(&script).map_err(|e| e.to_string())?;
    }
    let mut command = Command::new(root.join("env/bin/python"));
    command
        .arg(script)
        .arg(root)
        .arg(model)
        .env("PYTHONNOUSERSITE", "1")
        .env("PYTHONUNBUFFERED", "1")
        .env("TOKENIZERS_PARALLELISM", "false")
        .env("HF_HUB_OFFLINE", "1")
        .env_remove("PYTHONPATH")
        .env_remove("PYTHONHOME")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    jobs::isolate_process(&mut command);
    let mut child = command
        .spawn()
        .map_err(|e| format!("Could not start Qwen: {e}"))?;
    let input = child
        .stdin
        .take()
        .ok_or("Qwen input pipe is unavailable.")?;
    let output = child
        .stdout
        .take()
        .ok_or("Qwen output pipe is unavailable.")?;
    let errors = child
        .stderr
        .take()
        .ok_or("Qwen error pipe is unavailable.")?;
    let (send, receive) = mpsc::sync_channel(256);
    // Keep diagnostics bounded by forwarding only progress and protocol messages.
    let stdout_send = send.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(output).lines().map_while(Result::ok) {
            if stdout_send.send(line).is_err() {
                break;
            }
        }
    });
    std::thread::spawn(move || {
        for line in BufReader::new(errors).lines().map_while(Result::ok) {
            if send.send(line).is_err() {
                break;
            }
        }
    });
    Ok(Arc::new(Worker {
        model: model.into(),
        root: root.into(),
        child: Mutex::new(child),
        input: Mutex::new(input),
        lines: Mutex::new(receive),
    }))
}

pub(crate) fn generate(
    app: &tauri::AppHandle,
    root: &Path,
    model: &str,
    request: &serde_json::Value,
    output: &Path,
) -> Result<serde_json::Value, String> {
    let worker = {
        let mut state = STATE.lock().map_err(|e| e.to_string())?;
        if state
            .worker
            .as_ref()
            .is_some_and(|w| w.model != model || w.root != root || !w.alive())
        {
            if let Some(worker) = state.worker.take() {
                worker.stop();
            }
        }
        if state.worker.is_none() {
            state.worker = Some(spawn(root, model)?);
        }
        state.active = true;
        state.worker.as_ref().unwrap().clone()
    };
    let result = run(app, &worker, request, output);
    if let Ok(mut state) = STATE.lock() {
        state.active = false;
        if result.is_err() || state.desired.as_deref() != Some(model) {
            if let Some(worker) = state.worker.take() {
                worker.stop();
            }
        }
    }
    result
}
fn run(
    app: &tauri::AppHandle,
    worker: &Worker,
    request: &serde_json::Value,
    output: &Path,
) -> Result<serde_json::Value, String> {
    let ident = crate::timestamp_id();
    let message = serde_json::json!({"id":ident,"request":request,"output":output});
    {
        let mut input = worker.input.lock().map_err(|e| e.to_string())?;
        writeln!(input, "{message}")
            .and_then(|_| input.flush())
            .map_err(|e| format!("Qwen input failed: {e}"))?;
    }
    let lines = worker.lines.lock().map_err(|e| e.to_string())?;
    let started = Instant::now();
    let mut files = None;
    let mut diagnostics = std::collections::VecDeque::new();
    loop {
        jobs::check_cancelled(&CANCEL_UPSCALE)?;
        if started.elapsed() > Duration::from_secs(600) {
            return Err("Qwen generation timed out. Retry to restart the model.".into());
        }
        match lines.recv_timeout(Duration::from_millis(100)) {
            Ok(line) => {
                if let Some(payload) = line.strip_prefix(MARKER) {
                    let result: serde_json::Value =
                        serde_json::from_str(payload).map_err(|e| e.to_string())?;
                    if result["id"] != ident {
                        return Err("Qwen response did not match this job.".into());
                    }
                    if result["ok"] == true {
                        return files.ok_or("Qwen returned no audio files.".into());
                    }
                    return Err(result["error"]
                        .as_str()
                        .unwrap_or("Qwen generation failed.")
                        .into());
                }
                if let Ok(value) = serde_json::from_str::<serde_json::Value>(&line) {
                    if value.get("files").is_some() {
                        files = Some(value);
                    }
                }
                if line == "Loading audio model" || line == "Generating speech" {
                    emit_progress_detail(app, "Qwen3-TTS", line.clone(), None, Some(&line));
                }
                diagnostics.push_back(line);
                if diagnostics.len() > 12 {
                    diagnostics.pop_front();
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                return Err(format!(
                    "Qwen worker exited. {}",
                    diagnostics.into_iter().collect::<Vec<_>>().join("\n")
                ))
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if !worker.alive() {
                    return Err(format!(
                        "Qwen worker exited. {}",
                        diagnostics.into_iter().collect::<Vec<_>>().join("\n")
                    ));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn releasing_gpu_preserves_the_latest_requested_tool() {
        set_audio_generation_context(Some("qwen_06".into())).unwrap();
        shutdown();
        assert_eq!(STATE.lock().unwrap().desired.as_deref(), Some("qwen_06"));
        set_audio_generation_context(None).unwrap();
    }
}
