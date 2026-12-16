//! Generative audio: versioned installs, isolated CUDA workers, atomic WAV projects.
use crate::{
    emit_progress_detail, exports, jobs, output_dir_for, run_stage_with_heartbeat, OutputKind,
    CANCEL_UPSCALE,
};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
    time::Duration,
};
use tauri::Manager;

pub(crate) static LOCK: Mutex<()> = Mutex::new(());
const WORKER: &str = include_str!("audio_generation_runner.py");
const SENSE_WORKER: &str = include_str!("sensevoice_runner.py");
const SENSE_EXTRA: &str = include_str!("../audio-generation/sensevoice-extra.txt");
const PHONEME_SETUP: &str = include_str!("phoneme_setup.py");
const PHONEME_WORKER: &str = include_str!("voice_phoneme_worker.py");
const PHONEME_TIMING: &str = include_str!("voice_phoneme_timing.py");
const PHONEME_REQUIREMENTS: &str = include_str!("../audio-generation/phoneme.txt");
const VOICE_WORKER: &str = include_str!("voice_to_voice_runner.py");
const VOICE_TIMING: &str = include_str!("voice_to_voice_timing.py");
const QWEN_REQUIREMENTS: &str = include_str!("../audio-generation/qwen.txt");
const STABLE_REQUIREMENTS: &str = include_str!("../audio-generation/stable.txt");
const TRANSLATION_WORKER: &str = include_str!("translation_text_runner.py");
const OMNI_SETUP: &str = include_str!("omnivoice_setup.py");
pub(crate) const HYBRID_RUNTIME: &str = include_str!("dub_hybrid_runtime.py");
const VARIANTS: [&str; 11] = [
    "qwen_06",
    "qwen_clone_06",
    "qwen_17",
    "qwen_clone_17",
    "qwen_design",
    "stable_audio",
    "sensevoice",
    "phoneme_aligner",
    "translation_qwen_4b",
    "omnivoice_q8",
    "dub_hybrid",
];

fn variant(value: &str) -> Result<&str, String> {
    VARIANTS
        .contains(&value)
        .then_some(value)
        .ok_or("Unknown audio generation model.".into())
}
fn label(value: &str) -> &'static str {
    if value == "translation_qwen_4b" {
        "Qwen 4B · Local translation"
    } else if value == "omnivoice_q8" {
        "OmniVoice Q8"
    } else if value == "dub_hybrid" {
        "MOSS / CosyVoice · Dubbing"
    } else if value == "phoneme_aligner" {
        "Phoneme alignment"
    } else if value == "sensevoice" {
        "SenseVoice"
    } else if value == "stable_audio" {
        "Stable Audio Open Small"
    } else {
        "Qwen3-TTS"
    }
}
fn requirements(value: &str) -> &'static str {
    if matches!(value, "translation_qwen_4b" | "omnivoice_q8" | "dub_hybrid") {
        ""
    } else if value == "phoneme_aligner" {
        PHONEME_REQUIREMENTS
    } else if value == "stable_audio" {
        STABLE_REQUIREMENTS
    } else {
        QWEN_REQUIREMENTS
    }
}
fn python_version(value: &str) -> &'static str {
    if value == "stable_audio" {
        "3.10.19"
    } else {
        "3.12.12"
    }
}
#[cfg(target_os = "linux")]
fn runtime(value: &str) -> Result<crate::linux_runtimes::Runtime, String> {
    use sha2::{Digest, Sha256};
    variant(value)?;
    let worker_hash = if value == "translation_qwen_4b" { TRANSLATION_WORKER.to_string() } else if value == "omnivoice_q8" { OMNI_SETUP.to_string() } else if value == "dub_hybrid" { HYBRID_RUNTIME.to_string() } else if value == "sensevoice" { format!("{SENSE_WORKER}\n{SENSE_EXTRA}") } else if value == "phoneme_aligner" { format!("{PHONEME_SETUP}\n{PHONEME_WORKER}\n{PHONEME_TIMING}") } else { WORKER.to_string() };
    crate::linux_runtimes::Runtime::new(
        &format!("audio-{value}"),
        &format!(
            "{:x}",
            Sha256::digest(format!(
                "{value}\n{}\n{worker_hash}\n{}",
                python_version(value),
                requirements(value)
            ))
        ),
    )
}
fn root(value: &str) -> Result<PathBuf, String> {
    variant(value)?;
    #[cfg(target_os = "linux")]
    return Ok(runtime(value)?
        .selected(&crate::linux_runtimes::store()?.join(format!("uninstalled/audio-{value}"))));
    #[cfg(not(target_os = "linux"))]
    Err("Generative audio setup currently requires Linux and an NVIDIA CUDA GPU.".into())
}
pub(crate) fn python(root: &Path) -> PathBuf {
    root.join(if cfg!(windows) {
        "env/Scripts/python.exe"
    } else {
        "env/bin/python"
    })
}
fn ready(root: &Path) -> bool {
    root.join(".verified").is_file()
        && python(root).is_file()
        && ((root.join("native/audiocpp_cli").is_file()
            && root.join("models/moss_tts_v15_q4_k_codec_f16.gguf").is_file()
            && root.join("models/cosyvoice3-q8_0.gguf").is_file())
            || (root.join("models/omnivoice-base-Q8_0.gguf").is_file() && root.join("models/omnivoice-tokenizer-Q8_0.gguf").is_file() && root.join("bin/omnivoice-tts-linux-x86_64").is_file()) || root.join("models/model.safetensors").is_file() || root.join("models/model.pt").is_file() || root.join("models/pytorch_model.bin").is_file() || root.join("models/model.gguf").is_file())
        && root.join("model-revision.json").is_file()
}
pub(crate) fn installed_path(model: &str) -> Result<PathBuf, String> {
    let path = root(model)?;
    if ready(&path) {
        Ok(path)
    } else {
        Err(format!("Install or repair {} in Settings → Tool catalog → Audio.", label(model)))
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ModelStatus {
    installed: bool,
    has_files: bool,
    path: String,
}
#[tauri::command]
pub(crate) fn audio_generation_status(model: String) -> Result<ModelStatus, String> {
    let path = root(&model)?;
    Ok(ModelStatus {
        installed: ready(&path),
        has_files: path.is_dir(),
        path: path.display().to_string(),
    })
}
pub(crate) fn prefer_omnivoice_vulkan(command: &mut Command) {
    // When the NVIDIA ICD is installed, Vulkan device 0 can otherwise be the iGPU.
    if std::env::var_os("VK_DRIVER_FILES").is_none() && std::env::var_os("VK_ICD_FILENAMES").is_none() {
        let nvidia = ["/usr/share/vulkan/icd.d/nvidia_icd.json", "/etc/vulkan/icd.d/nvidia_icd.json"]
            .into_iter().find(|path| Path::new(path).is_file());
        if let Some(icd) = nvidia {
            command.env("VK_DRIVER_FILES", icd);
        }
    }
}

pub(crate) fn dub_device_order() -> Vec<String> {
    let Ok(settings) = crate::get_app_settings() else { return Vec::new() };
    if settings.automatic_dub_devices { return Vec::new(); }
    let cuda = crate::detect_cuda_devices().unwrap_or_default();
    let vulkan = crate::realesrgan::devices().unwrap_or_default();
    let mut order = settings.processing_device_priority;
    if order.is_empty() { order.push(settings.preferred_model_device); }
    order.into_iter().filter_map(|id| {
        if id.is_empty() || id == "-1" { return Some("CPU".into()); }
        cuda.iter().chain(vulkan.iter()).find(|device| device.id == id)
            .map(|device| device.name.clone())
    }).collect()
}

fn worker(path: &Path, operation: &str, model: &str) -> Command {
    let mut command = Command::new(python(path));
    if model == "translation_qwen_4b" { command.arg(path.join("translation_text_runner.py")).arg(operation).arg(path); }
    else if model == "omnivoice_q8" {
        command.arg(path.join("omnivoice_setup.py")).arg(path);
        prefer_omnivoice_vulkan(&mut command);
    }
    else if model == "dub_hybrid" { command.arg(path.join("dub_hybrid_runtime.py")).arg(path); }
    else if model == "phoneme_aligner" { command.arg(path.join("phoneme_setup.py")).arg(path); }
    else if model == "sensevoice" { command.arg(path.join("sensevoice_runner.py")).arg(operation).arg(path); }
    else { command.arg(path.join("audio_generation_runner.py")).args([operation, model]).arg(path); }
    command
        .env("PYTHONNOUSERSITE", "1")
        .env("PYTHONUNBUFFERED", "1")
        .env("TOKENIZERS_PARALLELISM", "false")
        .env("HF_HUB_DOWNLOAD_TIMEOUT", "120")
        .env("HF_XET_NUM_CONCURRENT_RANGE_GETS", "4")
        .env_remove("PYTHONPATH")
        .env_remove("PYTHONHOME")
        .env_remove("HF_HUB_CACHE")
        .env_remove("TRANSFORMERS_CACHE");
    command
}
pub(crate) fn stage(
    app: &tauri::AppHandle,
    model: &str,
    command: &mut Command,
    log: &mut String,
) -> Result<(), String> {
    run_stage_with_heartbeat(
        app,
        label(model),
        command,
        None,
        None,
        log,
        Some(Duration::from_secs(10)),
        None,
    )
    .map_err(|error| {
        format!(
            "{error}\n{}",
            log.lines()
                .rev()
                .take(12)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join("\n")
        )
    })
}
#[tauri::command]
pub(crate) async fn manage_audio_generation(
    app: tauri::AppHandle,
    model: String,
    uninstall: bool,
    job_id: Option<String>,
) -> Result<ModelStatus, String> {
    jobs::spawn(job_id,move || {
        let _guard=LOCK.try_lock().map_err(|_|"A generative audio operation is already running.")?;
        variant(&model)?;
        #[cfg(target_os="linux")]
        crate::audio_generation_session::invalidate(&model);
        #[cfg(target_os="linux")]
        {
            if uninstall { runtime(&model)?.detach()?; return audio_generation_status(model); }
            let install=runtime(&model)?.begin()?;
            let target=install.path();
            fs::write(target.join("audio_generation_runner.py"),WORKER).map_err(|e|e.to_string())?;
            if model == "translation_qwen_4b" {
                fs::write(target.join("translation_text_runner.py"), TRANSLATION_WORKER).map_err(|e| e.to_string())?;
            } else if model == "omnivoice_q8" {
                fs::write(target.join("omnivoice_setup.py"), OMNI_SETUP).map_err(|e| e.to_string())?;
            } else if model == "dub_hybrid" {
                fs::write(target.join("dub_hybrid_runtime.py"), HYBRID_RUNTIME).map_err(|e| e.to_string())?;
            } else {
                fs::write(target.join("requirements.txt"),requirements(&model)).map_err(|e|e.to_string())?;
            }
            if model == "phoneme_aligner" { fs::write(target.join("phoneme_setup.py"),PHONEME_SETUP).map_err(|e|e.to_string())?; fs::write(target.join("voice_phoneme_worker.py"),PHONEME_WORKER).map_err(|e|e.to_string())?; fs::write(target.join("voice_phoneme_timing.py"),PHONEME_TIMING).map_err(|e|e.to_string())?; }
            if model == "sensevoice" { fs::write(target.join("sensevoice_runner.py"),SENSE_WORKER).map_err(|e|e.to_string())?; fs::write(target.join("sensevoice-extra.txt"),SENSE_EXTRA).map_err(|e|e.to_string())?; }
            let uv=match crate::linux_runtimes::previous_uv() { Some(path)=>path, None=>crate::vosr::installer(&app,target)? };
            let mut log=String::new();
            let mut create=Command::new(&uv);
            create.args(["venv","--managed-python","--python",python_version(&model)]).arg(target.join("env"));
            crate::linux_runtimes::configure_uv(&mut create)?;stage(&app,&model,&mut create,&mut log)?;
            if !matches!(model.as_str(), "translation_qwen_4b" | "omnivoice_q8" | "dub_hybrid") {
                let mut libraries=Command::new(&uv);
                libraries.args(["pip","install","--python"]).arg(python(target)).args(["--extra-index-url","https://download.pytorch.org/whl/cu126","--index-strategy","unsafe-best-match","-r"]).arg(target.join("requirements.txt"));
                libraries.env("UV_HTTP_TIMEOUT","180");
                crate::linux_runtimes::configure_uv(&mut libraries)?;stage(&app,&model,&mut libraries,&mut log)?;
            }
            if model == "sensevoice" {
                let mut extra=Command::new(&uv);
                extra.args(["pip","install","--no-deps","--python"]).arg(python(target)).arg("-r").arg(target.join("sensevoice-extra.txt"));
                crate::linux_runtimes::configure_uv(&mut extra)?; stage(&app,&model,&mut extra,&mut log)?;
            }
            let mut download=worker(target,"setup",&model);
            if model == "translation_qwen_4b" {
                download.arg("--cache").arg(crate::linux_runtimes::store()?.join("assets/audio-translation"));
            } else if model == "omnivoice_q8" {
                download.arg("--cache").arg(crate::linux_runtimes::store()?.join("assets/omnivoice-q8"));
            } else if model == "dub_hybrid" {
                download.arg("--cache").arg(crate::linux_runtimes::store()?.join("assets/dub-hybrid"));
                download.arg("--device-order").arg(serde_json::to_string(&dub_device_order()).map_err(|e| e.to_string())?);
            }
            download.env("HF_HOME",crate::linux_runtimes::store()?.join("assets/audio-generation/hf"));
            if model == "phoneme_aligner" { download.env("HF_HUB_DISABLE_XET", "1"); }
            if model=="stable_audio" {
                let (token,_)=crate::transcription_credentials::read()?;
                if let Some(token)=token { download.env("HF_TOKEN",token); }
            }
            stage(&app,&model,&mut download,&mut log).map_err(|error| if model=="stable_audio" {format!("{error}\nAccept the Stable Audio model conditions on Hugging Face and save a read token in Settings → Preferences.")}else{error})?;
            crate::linux_runtimes::require_probe(&log,&["ready","modelReady"])?;
            install.publish()?;
            audio_generation_status(model)
        }
        #[cfg(not(target_os="linux"))]
        { let _=app; let _=uninstall; Err("Generative audio setup currently requires Linux and an NVIDIA CUDA GPU.".into()) }
    }).await
}

#[tauri::command]
pub(crate) async fn analyze_voice_delivery(app: tauri::AppHandle, source: String, duration: f64, words: Vec<serde_json::Value>, job_id: Option<String>) -> Result<Vec<serde_json::Value>, String> {
    jobs::spawn(job_id, move || {
        let _guard = LOCK.try_lock().map_err(|_| "A generative audio operation is already running.")?;
        if !Path::new(&source).is_file() || !duration.is_finite() || !(0.1..=3600.0).contains(&duration) || words.is_empty() || words.len() > 10000 { return Err("Choose and transcribe a valid source first.".into()); }
        let sense_root = self::root("sensevoice")?;
        if !ready(&sense_root) { return Err("Install SenseVoice in Settings → Tool catalog → Audio.".into()); }
        #[cfg(target_os = "linux")]
        crate::audio_generation_session::shutdown();
        let lease = crate::scratch::configured()?;
        let scratch = tempfile::Builder::new().prefix("voice-analysis-").tempdir_in(lease.path()).map_err(|e|e.to_string())?;
        let ffmpeg = crate::find_tool("ffmpeg").ok_or("FFmpeg is required for voice analysis.")?;
        let input = scratch.path().join("source.wav");
        let mut decode = Command::new(ffmpeg);
        decode.args(["-nostdin", "-v", "error", "-y", "-i"]).arg(source).args(["-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le"]).arg(&input);
        let mut log = String::new();
        stage(&app, "sensevoice", &mut decode, &mut log)?;
        let script = scratch.path().join("sensevoice_runner.py");
        fs::write(&script, SENSE_WORKER).map_err(|e|e.to_string())?;
        fs::write(scratch.path().join("voice_to_voice_timing.py"), VOICE_TIMING).map_err(|e|e.to_string())?;
        let request = scratch.path().join("request.json");
        let output = scratch.path().join("analysis.json");
        fs::write(&request, serde_json::to_vec(&serde_json::json!({"source": input, "duration": duration, "words": words})).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
        let mut command = Command::new(python(&sense_root));
        command.arg(script).arg("analyze").arg(&sense_root).arg("--request").arg(request).arg("--output").arg(&output).env("TMPDIR",scratch.path()).env("TMP",scratch.path()).env("TEMP",scratch.path()).env("HF_HUB_OFFLINE","1").env("PYTHONNOUSERSITE","1").env_remove("PYTHONPATH").env_remove("PYTHONHOME");
        stage(&app,"sensevoice",&mut command,&mut log)?;
        serde_json::from_slice(&fs::read(output).map_err(|e|e.to_string())?).map_err(|e|e.to_string())
    }).await
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GenerationOptions {
    pub model: String,
    pub prompt: String,
    pub output_name: String,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default = "default_speaker")]
    pub speaker: String,
    #[serde(default)]
    pub instruction: String,
    #[serde(default)]
    pub reference_path: String,
    #[serde(default)]
    pub reference_text: String,
    #[serde(default = "default_duration")]
    pub duration: f64,
    #[serde(default = "default_variations")]
    pub variations: u32,
    pub seed: Option<u32>,
    pub temperature: Option<f64>,
    pub top_p: Option<f64>,
    pub repetition_penalty: Option<f64>,
    #[serde(default)]
    pub voice_mode: String,
    #[serde(default)]
    pub source_audio_path: String,
    #[serde(default)]
    pub original_source_path: String,
    #[serde(default)]
    pub timing_summary: Option<serde_json::Value>,
    #[serde(default)]
    pub source_duration: f64,
    #[serde(default)]
    pub source_words: Vec<serde_json::Value>,
    #[serde(default)]
    pub delivery_analysis: Vec<serde_json::Value>,
}
fn default_language() -> String {
    "English".into()
}
fn default_speaker() -> String {
    "Ryan".into()
}
fn default_duration() -> f64 {
    5.0
}
fn default_variations() -> u32 {
    1
}
fn validate(options: &GenerationOptions) -> Result<(), String> {
    variant(&options.model)?;
    if matches!(options.model.as_str(), "sensevoice" | "phoneme_aligner" | "translation_qwen_4b" | "omnivoice_q8" | "dub_hybrid") { return Err("Choose a model supported by this audio tool.".into()); }
    if options.voice_mode == "voice_to_voice" {
        if options.original_source_path.is_empty() || !Path::new(&options.original_source_path).is_file() || options.original_source_path == options.source_audio_path { return Err("Choose the source again to separate and clean dialogue before generation.".into()); }
        if !matches!(options.model.as_str(), "qwen_17" | "qwen_clone_06" | "qwen_clone_17") {
            return Err("Choose an instruction-capable preset or a saved cloned voice.".into());
        }
        if !Path::new(&options.source_audio_path).is_file() || !options.source_duration.is_finite() || !(0.1..=3600.0).contains(&options.source_duration) || options.source_words.is_empty() || options.source_words.len() > 10000 {
            return Err("Choose source audio and transcribe it before generating.".into());
        }
    }
    if options.instruction.chars().count() > 2000 || options.reference_text.chars().count() > 4000 {
        return Err(
            "Use up to 2000 characters for voice instructions and 4000 for a reference transcript."
                .into(),
        );
    }
    if options.prompt.trim().is_empty() || options.prompt.chars().count() > 4000 {
        return Err("Enter a prompt of 1–4000 characters.".into());
    }
    if !options.duration.is_finite()
        || !(1.0..=11.0).contains(&options.duration)
        || !(1..=4).contains(&options.variations)
    {
        return Err("Choose 1–11 seconds and between one and four takes.".into());
    }
    if options.model.starts_with("qwen_clone")
        && (!Path::new(&options.reference_path).is_file()
            || options.reference_text.trim().is_empty())
    {
        return Err("Choose reference audio and enter its spoken transcript.".into());
    }
    Ok(())
}
#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Take {
    pub(crate) label: String,
    pub(crate) path: String,
    pub(crate) seed: u32,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GenerationResult {
    pub(crate) options: GenerationOptions,
    pub(crate) outputs: Vec<Take>,
    pub(crate) project_path: String,
}
#[derive(Deserialize, Serialize)]
struct Project {
    version: u32,
    kind: String,
    options: GenerationOptions,
    takes: Vec<Take>,
}
fn project(path: &Path) -> Result<Project, String> {
    let file = fs::File::open(path).map_err(|e| e.to_string())?;
    let data: Project = serde_json::from_reader(file.take(2 * 1024 * 1024))
        .map_err(|e| format!("Invalid generated audio project: {e}"))?;
    if data.version != 1
        || data.kind != "audio-generation"
        || data.takes.is_empty()
        || data.takes.len() > 4
    {
        return Err("Unsupported generated audio project.".into());
    }
    variant(&data.options.model)?;
    for take in &data.takes {
        local_file(path, &take.path)?;
    }
    if !data.options.reference_path.is_empty() {
        local_file(path, &data.options.reference_path)?;
    }
    if !data.options.source_audio_path.is_empty() {
        local_file(path, &data.options.source_audio_path)?;
    }
    if !data.options.original_source_path.is_empty() { local_file(path, &data.options.original_source_path)?; }
    Ok(data)
}
pub(crate) fn local_file(project: &Path, name: &str) -> Result<PathBuf, String> {
    if Path::new(name).components().count() != 1
        || name == ".."
        || name.contains(['/', '\\'])
        || !name.ends_with(".wav")
    {
        return Err("Project audio must be stored beside the project file.".into());
    }
    let parent = project
        .parent()
        .ok_or("Missing project folder.")?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let path = parent
        .join(name)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if path.parent() != Some(parent.as_path()) {
        return Err("Project audio escapes its folder.".into());
    }
    verify_wav(&path)?;
    Ok(path)
}
pub(crate) fn verify_wav(path: &Path) -> Result<(), String> {
    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut header = [0u8; 12];
    file.read_exact(&mut header).map_err(|e| e.to_string())?;
    if &header[..4] != b"RIFF"
        || &header[8..] != b"WAVE"
        || file.metadata().map_err(|e| e.to_string())?.len() < 44
    {
        return Err("The model did not produce a valid WAV.".into());
    }
    Ok(())
}
fn opened(app: &tauri::AppHandle, path: &Path, data: Project) -> Result<GenerationResult, String> {
    let mut options = data.options;
    if !options.reference_path.is_empty() {
        options.reference_path = local_file(path, &options.reference_path)?
            .display()
            .to_string();
    }
    if !options.source_audio_path.is_empty() {
        let source = local_file(path, &options.source_audio_path)?;
        app.asset_protocol_scope().allow_file(&source).map_err(|e| e.to_string())?;
        options.source_audio_path = source.display().to_string();
    }
    if !options.original_source_path.is_empty() {
        let source = local_file(path, &options.original_source_path)?;
        app.asset_protocol_scope().allow_file(&source).map_err(|e|e.to_string())?;
        options.original_source_path = source.display().to_string();
    }
    let mut outputs = data.takes;
    for take in &mut outputs {
        let audio = local_file(path, &take.path)?;
        app.asset_protocol_scope()
            .allow_file(&audio)
            .map_err(|e| e.to_string())?;
        take.path = audio.display().to_string();
    }
    Ok(GenerationResult {
        options,
        outputs,
        project_path: path.display().to_string(),
    })
}
pub(crate) fn load_project(app: &tauri::AppHandle, path: &Path) -> Result<GenerationResult,String> { opened(app,path,project(path)?) }

#[tauri::command]
pub(crate) async fn open_audio_generation_project(
    app: tauri::AppHandle,
    path: String,
) -> Result<GenerationResult, String> {
    jobs::spawn(None, move || {
        let path = Path::new(&path);
        let result=load_project(&app,path)?;
        let _=crate::audio_library::remember_project(&result.project_path);
        Ok(result)
    })
    .await
}
#[tauri::command]
pub(crate) async fn save_audio_generation_project(
    app: tauri::AppHandle,
    path: String,
    directory: String,
    takes: Option<Vec<usize>>,
) -> Result<GenerationResult, String> {
    jobs::spawn(None, move || {
        let source = Path::new(&path);
        let mut data = project(source)?;
        if let Some(indices) = takes {
            if indices.is_empty() || indices.iter().any(|i| *i >= data.takes.len()) {
                return Err("Enable at least one valid variation to save.".into());
            }
            data.takes = data.takes.into_iter().enumerate().filter_map(|(i, t)| indices.contains(&i).then_some(t)).collect();
            data.options.variations = data.takes.len() as u32;
        }
        let destination = Path::new(&directory);
        if !destination.is_dir() {
            return Err("Choose an existing folder for the project.".into());
        }
        let scratch = tempfile::tempdir_in(destination).map_err(|e| e.to_string())?;
        for take in &data.takes {
            fs::copy(
                local_file(source, &take.path)?,
                scratch.path().join(&take.path),
            )
            .map_err(|e| e.to_string())?;
        }
        if !data.options.reference_path.is_empty() {
            fs::copy(
                local_file(source, &data.options.reference_path)?,
                scratch.path().join(&data.options.reference_path),
            )
            .map_err(|e| e.to_string())?;
        }
        if !data.options.source_audio_path.is_empty() {
            fs::copy(local_file(source, &data.options.source_audio_path)?, scratch.path().join(&data.options.source_audio_path)).map_err(|e| e.to_string())?;
        }
        if !data.options.original_source_path.is_empty() { fs::copy(local_file(source, &data.options.original_source_path)?, scratch.path().join(&data.options.original_source_path)).map_err(|e|e.to_string())?; }
        fs::write(scratch.path().join("project.audio-generation.json"), serde_json::to_vec_pretty(&data).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        let folder = exports::publish_folder(scratch.path(), &destination.join("audio-project"))?;
        let path = folder.join("project.audio-generation.json");
        let result=load_project(&app,&path)?;
        let _=crate::audio_library::remember_project(&result.project_path);
        Ok(result)
    })
    .await
}
#[tauri::command]
pub(crate) async fn run_audio_generation(
    app: tauri::AppHandle,
    options: GenerationOptions,
    job_id: Option<String>,
) -> Result<GenerationResult, String> {
    jobs::spawn(job_id, move || {
        let _guard = LOCK
            .try_lock()
            .map_err(|_| "A generative audio operation is already running.")?;
        validate(&options)?;
        let root = root(&options.model)?;
        if !ready(&root) {
            return Err(format!(
                "Install or repair {} in Settings → Tool catalog → Audio.",
                label(&options.model)
            ));
        }
        let output = output_dir_for(
            OutputKind::Audio,
            if options.model == "stable_audio" {
                "sound-effects"
            } else {
                "voice"
            },
        )?;
        let scratch = tempfile::tempdir_in(&output).map_err(|e| e.to_string())?;
        let export = scratch.path().join("export");
        fs::create_dir(&export).map_err(|e| e.to_string())?;
        let mut request = options.clone();
        if options.voice_mode != "voice_to_voice" {
            request.source_audio_path.clear();
            request.original_source_path.clear();
            request.timing_summary = None;
            request.source_duration = 0.0;
            request.source_words.clear();
        } else {
            let info = crate::probe_audio(options.source_audio_path.clone())?;
            if !info.duration.is_finite() || (info.duration - options.source_duration).abs() > 0.1 {
                return Err("The source audio changed. Choose it again and retranscribe.".into());
            }
        }
        if !options.model.starts_with("qwen_clone") {
            request.reference_path.clear();
            request.reference_text.clear();
        }
        if options.model.starts_with("qwen_clone") {
            let info = crate::probe_audio(options.reference_path.clone())?;
            if !info.duration.is_finite() || !(0.5..=30.0).contains(&info.duration) {
                return Err("Choose reference audio between 0.5 and 30 seconds long.".into());
            }
            let ffmpeg =
                crate::find_tool("ffmpeg").ok_or("FFmpeg is required for voice references.")?;
            let reference = scratch.path().join("reference.wav");
            let mut decode = Command::new(ffmpeg);
            decode
                .args(["-nostdin", "-v", "error", "-i"])
                .arg(&options.reference_path)
                .args([
                    "-vn",
                    "-t",
                    "30",
                    "-ar",
                    "24000",
                    "-ac",
                    "1",
                    "-c:a",
                    "pcm_s16le",
                ])
                .arg(&reference);
            let mut log = String::new();
            stage(&app, &options.model, &mut decode, &mut log)?;
            request.reference_path = reference.display().to_string();
        }
        let request_file = scratch.path().join("request.json");
        fs::write(
            &request_file,
            serde_json::to_vec(&request).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        let mut command = worker(&root, "generate", &options.model);
        command
            .arg("--output")
            .arg(&export)
            .arg("--request")
            .arg(&request_file)
            .env("HF_HUB_OFFLINE", "1");
        emit_progress_detail(
            &app,
            label(&options.model),
            "Generating audio".into(),
            Some(5.0),
            Some("Generating audio"),
        );
        let result = {
            #[cfg(target_os = "linux")]
            if options.voice_mode == "voice_to_voice" {
                crate::audio_generation_session::shutdown();
                let worker_path = scratch.path().join("voice_to_voice_runner.py");
                fs::write(&worker_path, VOICE_WORKER).map_err(|e| e.to_string())?;
                fs::write(scratch.path().join("voice_to_voice_timing.py"), VOICE_TIMING).map_err(|e| e.to_string())?;
                let ffmpeg = crate::find_tool("ffmpeg").ok_or("FFmpeg is required for voice-to-voice.")?;
                let sense_root = self::root("sensevoice")?;
                if !ready(&sense_root) { return Err("Install SenseVoice in Settings → Tool catalog → Audio to analyze the source delivery.".into()); }
                let source = scratch.path().join("analysis.wav");
                let mut decode = Command::new(&ffmpeg);
                decode.args(["-nostdin", "-v", "error", "-y", "-i"]).arg(&options.source_audio_path).args(["-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le"]).arg(&source);
                let mut log = String::new();
                stage(&app, "sensevoice", &mut decode, &mut log)?;
                if request.delivery_analysis.is_empty() {
                fs::write(scratch.path().join("sensevoice_runner.py"), SENSE_WORKER).map_err(|e|e.to_string())?;
                let analysis_path = scratch.path().join("analysis.json");
                let analysis_request = serde_json::json!({"source": source, "duration": options.source_duration, "words": options.source_words});
                fs::write(&request_file, serde_json::to_vec(&analysis_request).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
                let mut analyze = Command::new(python(&sense_root));
                analyze.arg(scratch.path().join("sensevoice_runner.py")).arg("analyze").arg(&sense_root).arg("--request").arg(&request_file).arg("--output").arg(&analysis_path).env("TMPDIR", scratch.path()).env("TMP", scratch.path()).env("TEMP", scratch.path()).env("HF_HUB_OFFLINE", "1").env("PYTHONNOUSERSITE", "1").env_remove("PYTHONPATH").env_remove("PYTHONHOME");
                emit_progress_detail(&app, label(&options.model), "Analyzing source delivery".into(), Some(5.0), Some("Analyzing source delivery"));
                stage(&app, "sensevoice", &mut analyze, &mut log)?;
                request.delivery_analysis = serde_json::from_slice(&fs::read(analysis_path).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
                }
                let voice_request = serde_json::json!({"duration": options.source_duration, "words": options.source_words, "analysis": request.delivery_analysis, "model": options.model, "referencePath": request.reference_path, "referenceText": request.reference_text, "language": options.language, "speaker": options.speaker, "instruction": options.instruction, "seed": options.seed.unwrap_or(42)});
                fs::write(&request_file, serde_json::to_vec(&voice_request).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
                let mut voice_command = Command::new(python(&root));
                voice_command.arg(worker_path).arg("--model-path").arg(root.join("models")).arg("--output").arg(export.join("take-1.wav")).arg("--ffmpeg").arg(ffmpeg).arg("--request").arg(&request_file).env("TMPDIR", scratch.path()).env("TMP", scratch.path()).env("TEMP", scratch.path()).env("HF_HUB_OFFLINE", "1").env("PYTHONNOUSERSITE", "1").env_remove("PYTHONPATH").env_remove("PYTHONHOME");
                let mut log = String::new();
                stage(&app, &options.model, &mut voice_command, &mut log)?;
                let generated = log.lines().rev().find_map(|line| line.strip_prefix("XTUDIO_VOICE_TO_VOICE ").and_then(|value|serde_json::from_str::<serde_json::Value>(value).ok())).ok_or("Voice-to-voice worker returned no timing information.")?;
                let mut method = "phrase_fallback";
                let align_root = self::root("phoneme_aligner")?;
                if options.language.eq_ignore_ascii_case("english") && ready(&align_root) {
                    let generated_wav = export.join("take-1.wav");
                    let aligned_wav = export.join("aligned.wav");
                    let alignment_request = scratch.path().join("phoneme-request.json");
                    let payload = serde_json::json!({"source": source, "generated": generated_wav, "phrases": generated["phrases"]});
                    fs::write(&alignment_request, serde_json::to_vec(&payload).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
                    let mut align = Command::new(python(&align_root));
                    align.arg(align_root.join("voice_phoneme_worker.py")).arg("--request").arg(&alignment_request).arg("--model-path").arg(align_root.join("models")).arg("--output").arg(&aligned_wav).env("TMPDIR",scratch.path()).env("TMP",scratch.path()).env("TEMP",scratch.path()).env("HF_HUB_OFFLINE","1").env("PYTHONNOUSERSITE","1").env_remove("PYTHONPATH").env_remove("PYTHONHOME");
                    emit_progress_detail(&app, label(&options.model), "Aligning phonemes".into(), Some(85.0), Some("Aligning phonemes"));
                    let mut alignment_log = String::new();
                    let aligned = stage(&app, "phoneme_aligner", &mut align, &mut alignment_log);
                    jobs::check_cancelled(&CANCEL_UPSCALE)?;
                    if aligned.is_ok() && alignment_log.lines().rev().any(|line| line.strip_prefix("XTUDIO_PHONEME_ALIGNMENT ").and_then(|value|serde_json::from_str::<serde_json::Value>(value).ok()).is_some_and(|v|v.is_object())) && verify_wav(&aligned_wav).is_ok() {
                        fs::rename(&aligned_wav, &generated_wav).map_err(|e|e.to_string())?;
                        method = "phoneme";
                    }
                }
                let actual_duration = crate::probe_audio(export.join("take-1.wav").to_string_lossy().to_string())?.duration;
                request.timing_summary = Some(serde_json::json!({"sourceDuration": generated["sourceDuration"], "duration": actual_duration, "maxStartShift": generated["maxStartShift"], "method": method}));
                serde_json::json!({"files":[{"seed":options.seed.unwrap_or(42)}]})
            } else if options.model != "stable_audio" {
                crate::audio_generation_session::generate(&app, &root, &options.model, &serde_json::to_value(&request).map_err(|e| e.to_string())?, &export)?
            } else {
                crate::audio_generation_session::shutdown();
                let mut log = String::new();
                stage(&app, &options.model, &mut command, &mut log)?;
                log.lines().rev().find_map(|line| serde_json::from_str::<serde_json::Value>(line).ok()).ok_or("Worker returned no audio files.")?
            }
            #[cfg(not(target_os = "linux"))]
            {
                let mut log = String::new();
                stage(&app, &options.model, &mut command, &mut log)?;
                log.lines().rev().find_map(|line| serde_json::from_str::<serde_json::Value>(line).ok()).ok_or("Worker returned no audio files.")?
            }
        };
        jobs::check_cancelled(&CANCEL_UPSCALE)?;
        let count = if options.model == "stable_audio" {
            options.variations
        } else {
            1
        };
        let base_name =
            crate::audio_output_name(&options.output_name, Path::new("generated.wav"), "wav");
        let stem = Path::new(&base_name)
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or("audio");
        let mut takes = Vec::new();
        for i in 0..count {
            let source_name = format!("take-{}.wav", i + 1);
            verify_wav(&export.join(&source_name))?;
            let filename = if count == 1 {
                base_name.clone()
            } else {
                format!("{stem}_take-{}.wav", i + 1)
            };
            fs::rename(export.join(&source_name), export.join(&filename))
                .map_err(|e| e.to_string())?;
            let seed = result["files"][i as usize]["seed"]
                .as_u64()
                .ok_or("Worker returned no seed.")? as u32;
            takes.push(Take {
                label: format!("Take {}", i + 1),
                path: filename,
                seed,
            });
        }
        let mut saved = request.clone();
        saved.output_name = base_name.clone();
        if !request.reference_path.is_empty() {
            let reference = (0..)
                .map(|index| exports::candidate(&export.join("reference.wav"), index))
                .find(|path| !path.exists())
                .ok_or("Could not name the reference audio.")?;
            fs::copy(&request.reference_path, &reference).map_err(|e| e.to_string())?;
            saved.reference_path = reference.file_name().unwrap().to_string_lossy().to_string();
        }
        if options.voice_mode == "voice_to_voice" {
            let ffmpeg = crate::find_tool("ffmpeg").ok_or("FFmpeg is required for voice-to-voice.")?;
            let source = (0..).map(|index| exports::candidate(&export.join("source.wav"), index)).find(|path| !path.exists()).ok_or("Could not name the source audio.")?;
            let mut decode = Command::new(ffmpeg);
            decode.args(["-nostdin", "-v", "error", "-y", "-i"]).arg(&options.source_audio_path).args(["-vn", "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le"]).arg(&source);
            let mut log = String::new();
            stage(&app, &options.model, &mut decode, &mut log)?;
            verify_wav(&source)?;
            saved.source_audio_path = source.file_name().unwrap().to_string_lossy().to_string();
            if !options.original_source_path.is_empty() {
                let original = export.join("original-source.wav");
                verify_wav(Path::new(&options.original_source_path))?;
                fs::copy(&options.original_source_path, &original).map_err(|e|e.to_string())?;
                verify_wav(&original)?;
                saved.original_source_path = "original-source.wav".into();
            }
        }
        let data = Project {
            version: 1,
            kind: "audio-generation".into(),
            options: saved,
            takes,
        };
        fs::write(
            export.join("project.audio-generation.json"),
            serde_json::to_vec_pretty(&data).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        let name = crate::safe_output_filename(&options.output_name, "audio");
        let name = Path::new(&name)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("audio");
        jobs::check_cancelled(&CANCEL_UPSCALE)?;
        let folder = exports::publish_folder(&export, &output.join(name))?;
        let path = folder.join("project.audio-generation.json");
        emit_progress_detail(
            &app,
            label(&options.model),
            "Complete".into(),
            Some(100.0),
            Some("Complete"),
        );
        let result=load_project(&app,&path)?;
        let _=crate::audio_library::remember_project(&result.project_path);
        Ok(result)
    })
    .await
}
// Version the sample cache whenever this shared script changes.
const VOICE_SAMPLE_TEXT: &str = "Hello! This is a carefully crafted test script featuring different English words and sounds for a thirty-second voiceover. The quick brown fox jumps over the lazy dog. She sells seashells by the seashore. Numbers include one, two, three, and forty-two. How does this sound to you? Bright voices bring beautiful melodies while deep voices carry warmth and emotion. I can speak softly or loudly, slowly or quickly, happily or thoughtfully. This sample helps clone natural speech patterns effectively.";

#[tauri::command]
pub(crate) async fn preview_audio_voice(
    app: tauri::AppHandle,
    model: String,
    speaker: String,
    target_language: Option<crate::audio_translation::TargetLanguage>,
    job_id: Option<String>,
) -> Result<String, String> {
    jobs::spawn(job_id,move||{
        let _guard=LOCK.try_lock().map_err(|_|"A generative audio operation is already running.")?;
        if !["qwen_06","qwen_17"].contains(&model.as_str()) || !["Ryan","Aiden","Vivian","Serena","Uncle_Fu","Dylan","Eric","Ono_Anna","Sohee"].contains(&speaker.as_str()){return Err("Choose an installed preset model and a supported voice.".into());}
        let model_root=root(&model)?;
        if !ready(&model_root){return Err("Install the preset voice model in Settings → Tool catalog → Audio.".into());}
        let (language, text, slot) = match target_language {
            Some(target) => (target.name(), target.reference_text(), format!("v2-{model}-{}", target.name().to_ascii_lowercase())),
            None => ("English", VOICE_SAMPLE_TEXT, format!("v2-{model}")),
        };
        #[cfg(target_os="linux")]
        let cache=crate::linux_runtimes::profile_data("audio-voice-samples", &slot)?;
        #[cfg(not(target_os="linux"))]
        let cache=crate::workspace_root().join("temp/audio-voice-samples").join(slot);
        fs::create_dir_all(&cache).map_err(|e|e.to_string())?;
        let target=cache.join(format!("{speaker}.wav"));
        if !target.is_file(){
            let scratch=tempfile::tempdir_in(&cache).map_err(|e|e.to_string())?;
            let request=serde_json::json!({"prompt":text,"maxNewTokens":1024,"language":language,"speaker":speaker,"seed":42});
            let input=scratch.path().join("request.json");fs::write(&input,serde_json::to_vec(&request).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
            let mut command=worker(&model_root,"generate",&model);
            command.arg("--output").arg(scratch.path()).arg("--request").arg(input).env("HF_HUB_OFFLINE","1");
            #[cfg(target_os="linux")]
            crate::audio_generation_session::generate(&app,&model_root,&model,&request,scratch.path())?;
            #[cfg(not(target_os="linux"))]
            stage(&app,&model,&mut command,&mut String::new())?;
            jobs::check_cancelled(&CANCEL_UPSCALE)?;
            verify_wav(&scratch.path().join("take-1.wav"))?;
            fs::rename(scratch.path().join("take-1.wav"),&target).map_err(|e|e.to_string())?;
        }
        verify_wav(&target)?;app.asset_protocol_scope().allow_file(&target).map_err(|e|e.to_string())?;
        Ok(target.display().to_string())
    }).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_unknown_models_and_escaping_project_paths() {
        assert!(variant("../../python").is_err());
        assert!(local_file(Path::new("/tmp/project.json"), "../outside.wav").is_err());
        assert!(local_file(Path::new("/tmp/project.json"), "/outside.wav").is_err());
    }
    #[test]
    fn projects_resolve_only_existing_adjacent_wavs() {
        let folder = tempfile::tempdir().unwrap();
        let options: GenerationOptions = serde_json::from_value(serde_json::json!({
            "model":"qwen_06", "prompt":"Hello.", "outputName":"voice.wav"
        }))
        .unwrap();
        let data = Project {
            version: 1,
            kind: "audio-generation".into(),
            options,
            takes: vec![Take {
                label: "Take 1".into(),
                path: "take-1.wav".into(),
                seed: 42,
            }],
        };
        let path = folder.path().join("project.audio-generation.json");
        fs::write(&path, serde_json::to_vec(&data).unwrap()).unwrap();
        assert!(project(&path).is_err());
        let mut wav = vec![0u8; 44];
        wav[..4].copy_from_slice(b"RIFF");
        wav[8..12].copy_from_slice(b"WAVE");
        fs::write(folder.path().join("take-1.wav"), &wav).unwrap();
        let opened = project(&path).unwrap();
        assert_eq!(opened.options.prompt, "Hello.");
        assert_eq!(opened.takes[0].seed, 42);
        assert!(validate(&opened.options).is_ok());
    }
    #[test]
    fn voice_project_requires_a_local_source_and_preserves_word_timing() {
        let folder = tempfile::tempdir().unwrap();
        let mut wav = vec![0u8; 44];
        wav[..4].copy_from_slice(b"RIFF");
        wav[8..12].copy_from_slice(b"WAVE");
        fs::write(folder.path().join("source.wav"), &wav).unwrap();
        fs::write(folder.path().join("take-1.wav"), &wav).unwrap();
        let options: GenerationOptions = serde_json::from_value(serde_json::json!({
            "model":"qwen_17", "prompt":"Hello.", "outputName":"voice.wav",
            "voiceMode":"voice_to_voice", "sourceAudioPath":"source.wav", "sourceDuration":2.0,
            "sourceWords":[{"word":"Hello.","start":0.1,"end":0.8}]
        })).unwrap();
        let mut data = Project { version:1, kind:"audio-generation".into(), options, takes:vec![Take {label:"Take 1".into(),path:"take-1.wav".into(),seed:42}] };
        let path = folder.path().join("project.audio-generation.json");
        fs::write(&path, serde_json::to_vec(&data).unwrap()).unwrap();
        let reopened = project(&path).unwrap();
        assert_eq!(reopened.options.voice_mode, "voice_to_voice");
        assert_eq!(reopened.options.source_words[0]["word"], "Hello.");
        data.options.source_audio_path = "../outside.wav".into();
        fs::write(&path, serde_json::to_vec(&data).unwrap()).unwrap();
        assert!(project(&path).is_err());
    }
    #[test]
    fn voice_conversion_requires_distinct_prepared_and_original_files() {
        let folder = tempfile::tempdir().unwrap();
        let original = folder.path().join("original.wav");
        let cleaned = folder.path().join("cleaned.wav");
        fs::write(&original, b"original").unwrap();
        fs::write(&cleaned, b"cleaned").unwrap();
        let mut options: GenerationOptions = serde_json::from_value(serde_json::json!({
            "model":"qwen_17", "prompt":"Hello.", "outputName":"voice.wav",
            "voiceMode":"voice_to_voice", "sourceAudioPath":cleaned, "sourceDuration":2.0,
            "sourceWords":[{"word":"Hello.","start":0.1,"end":0.8}]
        })).unwrap();
        assert!(validate(&options).unwrap_err().contains("separate and clean"));
        options.original_source_path = options.source_audio_path.clone();
        assert!(validate(&options).is_err());
        options.original_source_path = original.display().to_string();
        assert!(validate(&options).is_ok());
    }

    #[test]
    fn rejects_empty_prompt_and_invalid_generation_dimensions() {
        let mut options: GenerationOptions = serde_json::from_value(serde_json::json!({
            "model":"stable_audio", "prompt":"Rain.", "outputName":"rain.wav"
        }))
        .unwrap();
        assert!(validate(&options).is_ok());
        options.duration = f64::NAN;
        assert!(validate(&options).is_err());
        options.duration = 5.0;
        options.variations = 5;
        assert!(validate(&options).is_err());
        options.variations = 1;
        options.prompt = " ".into();
        assert!(validate(&options).is_err());
    }
}
