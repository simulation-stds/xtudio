//! Verified per-user Linux FaceFusion and RIFE generations. No Conda/global Python changes.
use crate::{
    linux_runtimes::{self, Runtime},
    FaceFusionOptions, FaceFusionStatus, JobProgressRange, JobResult, OutputKind,
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    time::Duration,
};
const FACE_VERSION: &str = "3.3.2";
const FACE_PROBE: &str = r#"import json, sys, numpy as np, onnx, onnxruntime as ort
provider = {'default':'CPUExecutionProvider','cuda':'CUDAExecutionProvider','openvino':'OpenVINOExecutionProvider'}[sys.argv[1]]
if hasattr(ort,'preload_dlls') and sys.argv[1]=='cuda': ort.preload_dlls()
assert provider in ort.get_available_providers(), 'Requested provider is not available: '+provider
x=onnx.helper.make_tensor_value_info('x',onnx.TensorProto.FLOAT,[1,3])
y=onnx.helper.make_tensor_value_info('y',onnx.TensorProto.FLOAT,[1,3])
model=onnx.helper.make_model(onnx.helper.make_graph([onnx.helper.make_node('Add',['x','x'],['y'])],'probe',[x],[y]),opset_imports=[onnx.helper.make_opsetid('',13)])
model.ir_version=8
options=ort.SessionOptions()
if sys.argv[1]!='default': options.add_session_config_entry('session.disable_cpu_ep_fallback','1')
session=ort.InferenceSession(model.SerializeToString(),sess_options=options,providers=[provider])
assert provider in session.get_providers(), 'Requested provider could not load'
assert np.allclose(session.run(None,{'x':np.ones((1,3),dtype=np.float32)})[0],2)
print('XTUDIO_PROVIDER_OK:'+provider)
"#;
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Status {
    tool: String,
    pub(crate) installed: bool,
    path: String,
    version: String,
    provider: String,
    models: Vec<String>,
    message: String,
}
fn verify_download(path: &Path, expected: &str) -> Result<(), String> {
    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut hash = Sha256::new();
    let mut buffer = [0; 65536];
    loop {
        let n = file.read(&mut buffer).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hash.update(&buffer[..n]);
    }
    if format!("{:x}", hash.finalize()) != expected {
        return Err("The runtime download failed its integrity check. Retry installation.".into());
    }
    Ok(())
}
fn provider(value: &str) -> Result<&str, String> {
    match value {
        "cpu" | "default" | "" => Ok("default"),
        "cuda" => Ok("cuda"),
        "openvino" => Ok("openvino"),
        _ => Err(
            "Linux FaceSwap supports CPU, CUDA or OpenVINO. Choose a provider in Settings.".into(),
        ),
    }
}
fn runtime(tool: &str, p: &str) -> Result<Runtime, String> {
    let recipe = match tool {
        "facefusion" => format!("facefusion-{FACE_VERSION}-py312-{p}-v1"),
        "rife" => "rife-20221029-linux-v1".into(),
        _ => return Err("Unknown video runtime".into()),
    };
    Runtime::for_slot(tool, if tool == "facefusion" { p } else { tool }, &recipe)
}
fn selected_provider() -> String {
    linux_runtimes::preference("facefusion-provider")
        .filter(|p| provider(p).is_ok())
        .unwrap_or("default".into())
}
pub(crate) fn root(tool: &str) -> Result<PathBuf, String> {
    runtime(tool, &selected_provider()).map(|r| {
        r.selected(
            &linux_runtimes::store()
                .unwrap_or_default()
                .join("uninstalled-video-runtime"),
        )
    })
}
pub(crate) fn rife_executable() -> Option<PathBuf> {
    let p = root("rife").ok()?.join("rife-ncnn-vulkan");
    p.is_file().then_some(p)
}
pub(crate) fn operation(tool: &str) -> Result<fs::File, String> {
    if !["facefusion", "rife"].contains(&tool) {
        return Err("Unknown video runtime".into());
    }
    let dir = linux_runtimes::store()?.join("locks");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    linux_runtimes::file_lock(&dir.join(format!("{tool}.lock")))
}
fn model_names(root: &Path) -> Vec<String> {
    let mut models: Vec<_> = fs::read_dir(root.join("models"))
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter(|e| crate::rife_model_ready(&e.path()))
        .filter_map(|e| e.file_name().into_string().ok())
        .collect();
    models.sort();
    models
}
pub(crate) fn status(tool: &str) -> Result<Status, String> {
    let root = root(tool)?;
    let p = selected_provider();
    let installed = if tool == "facefusion" {
        root.join("env/bin/python").is_file()
            && root.join("repo/facefusion.py").is_file()
            && root.join("provider-ok").is_file()
    } else {
        root.join("rife-ncnn-vulkan").is_file() && !model_names(&root).is_empty()
    };
    Ok(Status {
        tool: tool.into(),
        installed,
        path: root.to_string_lossy().into(),
        version: if tool == "facefusion" {
            format!("FaceFusion {FACE_VERSION}")
        } else {
            "RIFE 20221029".into()
        },
        provider: p,
        models: model_names(&root),
        message: if installed {
            "Verified shared runtime. Use Check installation to retest it.".into()
        } else {
            "Install the shared runtime in Settings to use this tool.".into()
        },
    })
}
pub(crate) fn face_status() -> FaceFusionStatus {
    let p = selected_provider();
    let root = root("facefusion").unwrap_or_default();
    let ready = status("facefusion").is_ok_and(|s| s.installed);
    FaceFusionStatus {
        state: if ready { "installed" } else { "missing" }.into(),
        repo_path: root.join("repo").to_string_lossy().into(),
        env_name: "Managed Python 3.12".into(),
        current_size_label: crate::format_bytes(crate::dir_size(&root)),
        estimated_install_label: "Python environment plus models downloaded on first use".into(),
        available_providers: if ready {
            vec![match p.as_str() {
                "cuda" => "CUDAExecutionProvider",
                "openvino" => "OpenVINOExecutionProvider",
                _ => "CPUExecutionProvider",
            }
            .into()]
        } else {
            vec![]
        },
        runtime_label: p,
        provider_warning: String::new(),
        message: if ready {
            "Linux FaceSwap runtime ready. Face models download on first use."
        } else {
            "Set up Linux FaceSwap in Settings → Tool catalog → Video → FaceFusion."
        }
        .into(),
    }
}
fn run(
    app: &tauri::AppHandle,
    label: &str,
    command: &mut Command,
    log: &mut String,
) -> Result<(), String> {
    command
        .env("PYTHONNOUSERSITE", "1")
        .env("PYTHONUNBUFFERED", "1")
        .env("PYTHONDONTWRITEBYTECODE", "1")
        .env_remove("PYTHONHOME")
        .env_remove("PYTHONPATH");
    crate::run_stage_with_heartbeat(
        app,
        label,
        command,
        None,
        None,
        log,
        Some(Duration::from_secs(15)),
        None,
    )
}
fn probe_face(
    app: &tauri::AppHandle,
    root: &Path,
    p: &str,
    log: &mut String,
) -> Result<(), String> {
    run(
        app,
        "FaceSwap provider check",
        Command::new(root.join("env/bin/python"))
            .arg("-c")
            .arg(FACE_PROBE)
            .arg(p),
        log,
    )?;
    crate::find_tool("curl").ok_or("Install system curl before checking FaceSwap")?;
    crate::find_tool("ffmpeg").ok_or("Install system FFmpeg before checking FaceSwap")?;
    let mut command = face_command(root)?;
    command.args(["headless-run", "--help"]);
    run(app, "FaceSwap command check", &mut command, log)
}
fn face_command(root: &Path) -> Result<Command, String> {
    let p = fs::read_to_string(root.join("provider")).map_err(|e| e.to_string())?;
    let mut command = Command::new(root.join("env/bin/python"));
    command.current_dir(root.join("repo")).arg("-c").arg("import sys,runpy,onnxruntime as ort; provider=sys.argv.pop(1); ort.preload_dlls() if provider=='cuda' and hasattr(ort,'preload_dlls') else None; sys.argv[0]='facefusion.py'; runpy.run_path('facefusion.py',run_name='__main__')").arg(p.trim());
    Ok(command)
}
pub(crate) fn install_face(app: tauri::AppHandle, value: String) -> Result<JobResult, String> {
    let _operation = operation("facefusion")?;
    let p = provider(&value)?;
    crate::jobs::reset_legacy(&crate::CANCEL_UPSCALE);
    crate::find_tool("ffmpeg").ok_or("Install FFmpeg first")?;
    crate::find_tool("curl")
        .ok_or("Install system curl first; FaceFusion uses it to download models")?;
    let installation = runtime("facefusion", p)?.begin()?;
    let root = installation.path();
    let mut log = String::new();
    let uv = crate::vosr::installer(&app, root)?;
    let mut create = Command::new(&uv);
    linux_runtimes::configure_uv(&mut create)?;
    create
        .args(["venv", "--clear", "--python", "3.12"])
        .arg(root.join("env"));
    run(&app, "FaceSwap Python runtime", &mut create, &mut log)?;
    let archive = root.join("source.zip");
    crate::download_with_progress(
        &app,
        "FaceSwap source",
        &format!("https://github.com/facefusion/facefusion/archive/refs/tags/{FACE_VERSION}.zip"),
        &archive,
    )?;
    verify_download(
        &archive,
        "13f22b254b69f859b4c7837009295b07bc6a6568966531c6b3abf28ff59e1bcb",
    )?;
    let extraction = tempfile::tempdir_in(root).map_err(|e| e.to_string())?;
    crate::unzip_archive(&archive, extraction.path())?;
    let script = crate::find_file_by_name(extraction.path(), "facefusion.py")
        .ok_or("FaceFusion package has no entry point")?;
    if root.join("repo").exists() {
        fs::remove_dir_all(root.join("repo")).map_err(|e| e.to_string())?;
    }
    crate::copy_dir_all(
        script.parent().ok_or("Invalid FaceFusion package")?,
        &root.join("repo"),
    )?;
    let requirements =
        fs::read_to_string(root.join("repo/requirements.txt")).map_err(|e| e.to_string())?;
    let mut requirements = requirements
        .lines()
        .filter(|l| !l.starts_with("onnxruntime"))
        .collect::<Vec<_>>()
        .join("\n");
    requirements.push_str(match p {
        "cuda" => "\nonnxruntime-gpu[cuda,cudnn]==1.22.0\n",
        "openvino" => "\nonnxruntime-openvino==1.22.0\n",
        _ => "\nonnxruntime==1.22.0\n",
    });
    fs::write(root.join("requirements.txt"), requirements).map_err(|e| e.to_string())?;
    let mut pip = Command::new(&uv);
    linux_runtimes::configure_uv(&mut pip)?;
    pip.args(["pip", "install", "--python"])
        .arg(root.join("env/bin/python"))
        .arg("-r")
        .arg(root.join("requirements.txt"));
    run(&app, "FaceSwap dependencies", &mut pip, &mut log)?;
    fs::write(root.join("provider"), p).map_err(|e| e.to_string())?;
    if let Ok(previous) = self::root("facefusion") {
        linux_runtimes::seed(
            &previous.join("repo/.assets"),
            &root.join("repo/.assets"),
            &["models"],
        )?;
    }
    probe_face(&app, root, p, &mut log)?;
    fs::write(root.join("provider-ok"), p).map_err(|e| e.to_string())?;
    crate::jobs::check_cancelled(&crate::CANCEL_UPSCALE)?;
    fs::remove_file(&archive).map_err(|e| e.to_string())?;
    drop(extraction);
    let root = installation.publish()?;
    linux_runtimes::write_preference("facefusion-provider", p)?;
    Ok(JobResult {
        output_path: root.to_string_lossy().into(),
        log,
    })
}
fn upstream_model(name: &str) -> Result<&str, String> {
    match name {
        "rife-v4.6" => Ok("rife-v4.6"),
        "rife-v4.0" => Ok("rife-v4"),
        "rife-v3.1" => Ok("rife-v3.1"),
        "rife-anime" => Ok("rife-anime"),
        _ => Err("Choose a supported RIFE model".into()),
    }
}
fn probe_rife(
    app: &tauri::AppHandle,
    root: &Path,
    model: &str,
    log: &mut String,
) -> Result<(), String> {
    let temp = tempfile::tempdir().map_err(|e| e.to_string())?;
    let input = temp.path().join("input");
    let output = temp.path().join("output");
    fs::create_dir(&input).map_err(|e| e.to_string())?;
    fs::create_dir(&output).map_err(|e| e.to_string())?;
    let ffmpeg = crate::find_tool("ffmpeg").ok_or("Install FFmpeg first")?;
    run(
        app,
        "RIFE test frames",
        Command::new(ffmpeg)
            .args([
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=s=32x32:r=2",
                "-frames:v",
                "2",
                "-threads",
                "1",
                "-y",
            ])
            .arg(input.join("%08d.png")),
        log,
    )?;
    run(
        app,
        "RIFE CPU inference check",
        Command::new(root.join("rife-ncnn-vulkan"))
            .arg("-i")
            .arg(input)
            .arg("-o")
            .arg(&output)
            .arg("-m")
            .arg(root.join("models").join(model))
            .args(["-g", "-1", "-j", "1:1:1", "-f", "%08d.png"]),
        log,
    )?;
    crate::interpolation::sequence(&output, "", 1, 4)
}
pub(crate) fn install_rife(
    app: tauri::AppHandle,
    selected: Option<Vec<String>>,
) -> Result<JobResult, String> {
    if std::env::consts::ARCH != "x86_64" {
        return Err("The bundled Linux RIFE package currently supports x86-64 only".into());
    }
    let selected = selected.unwrap_or_else(|| vec!["rife-v4.6".into()]);
    if selected.len() != 1 {
        return Err("Choose one RIFE model".into());
    }
    let model = &selected[0];
    let upstream = upstream_model(model)?;
    let _operation = operation("rife")?;
    crate::jobs::reset_legacy(&crate::CANCEL_UPSCALE);
    let install = runtime("rife", "")?.begin()?;
    let root = install.path();
    let mut log = String::new();
    let zip = root.join("rife.zip");
    crate::download_with_progress(&app,"RIFE Linux runtime","https://github.com/nihui/rife-ncnn-vulkan/releases/download/20221029/rife-ncnn-vulkan-20221029-ubuntu.zip",&zip)?;
    verify_download(
        &zip,
        "1e2c7ee7fa7daa326542d50622f0afedc80cf6f1858bda411d16385ffa5cdf68",
    )?;
    let temp = tempfile::tempdir_in(root).map_err(|e| e.to_string())?;
    crate::unzip_archive(&zip, temp.path())?;
    let binary = crate::find_file_by_name(temp.path(), "rife-ncnn-vulkan")
        .ok_or("Linux RIFE package has no executable")?;
    let package = binary.parent().ok_or("Invalid RIFE package")?;
    let weights = if crate::rife_model_ready(&package.join(upstream)) {
        package.join(upstream)
    } else {
        package.join("models").join(upstream)
    };
    if !crate::rife_model_ready(&weights) {
        return Err(format!("The Linux RIFE package does not include {model}"));
    }
    if let Ok(previous) = self::root("rife") {
        linux_runtimes::seed(&previous, root, &["models"])?;
    }
    fs::create_dir_all(root.join("models")).map_err(|e| e.to_string())?;
    if root.join("models").join(model).exists() {
        fs::remove_dir_all(root.join("models").join(model)).map_err(|e| e.to_string())?;
    }
    crate::copy_dir_all(&weights, &root.join("models").join(model))?;
    fs::copy(binary, root.join("rife-ncnn-vulkan")).map_err(|e| e.to_string())?;
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(
        root.join("rife-ncnn-vulkan"),
        fs::Permissions::from_mode(0o755),
    )
    .map_err(|e| e.to_string())?;
    probe_rife(&app, root, model, &mut log)?;
    crate::jobs::check_cancelled(&crate::CANCEL_UPSCALE)?;
    fs::remove_file(&zip).map_err(|e| e.to_string())?;
    drop(temp);
    let root = install.publish()?;
    Ok(JobResult {
        output_path: root.to_string_lossy().into(),
        log,
    })
}
#[tauri::command]
pub(crate) async fn linux_video_runtime(tool: String, action: String) -> Result<Status, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if action == "status" {
            let _storage = if linux_runtimes::automatic_storage_enabled() { Some(crate::jobs::storage_activity()?) } else { None };
            return status(&tool);
        }
        let _operation = operation(&tool)?;
        match action.as_str() {
            "status" => {}
            "remove" => {
                let p = selected_provider();
                runtime(&tool, &p)?.detach()?;
            }
            _ => return Err("Unknown runtime action".into()),
        };
        status(&tool)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub(crate) async fn check_linux_video_runtime(
    app: tauri::AppHandle,
    tool: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _operation = operation(&tool)?;
        let root = root(&tool)?;
        let mut log = String::new();
        match tool.as_str() {
            "facefusion" => probe_face(&app, &root, &selected_provider(), &mut log)?,
            "rife" => {
                let model = model_names(&root)
                    .into_iter()
                    .next()
                    .ok_or("Install a RIFE model first")?;
                probe_rife(&app, &root, &model, &mut log)?;
            }
            _ => return Err("Unknown runtime".into()),
        };
        Ok("Inference check passed".into())
    })
    .await
    .map_err(|e| e.to_string())?
}
pub(crate) fn face_job(
    app: tauri::AppHandle,
    options: FaceFusionOptions,
) -> Result<JobResult, String> {
    let _operation = operation("facefusion")?;
    crate::jobs::reset_legacy(&crate::CANCEL_UPSCALE);
    let root = root("facefusion")?;
    if !status("facefusion")?.installed {
        return Err("Set up FaceFusion in Settings first".into());
    }
    let requested = provider(&options.execution_provider)?;
    if requested != selected_provider() {
        return Err("Select the provider installed in Settings".into());
    }
    if !options.trim_start.is_finite()
        || !options.trim_end.is_finite()
        || options.trim_start < 0.0
        || options.trim_end <= options.trim_start
    {
        return Err("Choose a nonempty video selection".into());
    }
    if !["face_swap", "swap_enhance", "face_enhance"].contains(&options.processor_preset.as_str()) {
        return Err("Unknown FaceSwap processor".into());
    }
    let input = fs::canonicalize(&options.input_path).map_err(|e| e.to_string())?;
    let source = fs::canonicalize(&options.source_path).map_err(|e| e.to_string())?;
    let ffmpeg = crate::find_tool("ffmpeg").ok_or("Install FFmpeg first")?;
    let temp = tempfile::tempdir().map_err(|e| e.to_string())?;
    let target = temp.path().join("selection.mp4");
    let mut log = String::new();
    let mut trim = Command::new(ffmpeg);
    trim.args(["-hide_banner", "-y"]);
    crate::add_trim_args(&mut trim, options.trim_start, options.trim_end);
    trim.arg("-i")
        .arg(input)
        .args([
            "-c:v", "libx264", "-crf", "18", "-preset", "fast", "-c:a", "aac",
        ])
        .arg(&target);
    run(&app, "FaceSwap selection", &mut trim, &mut log)?;
    let mut name = crate::safe_output_filename(&options.output_name, "faceswap.mp4");
    if !name.to_lowercase().ends_with(".mp4") {
        name.push_str(".mp4");
    }
    let export = crate::exports::ExportFile::new(
        crate::output_dir_for(OutputKind::Video, "facefusion")?.join(name),
    )?;
    let mut command = face_command(&root)?;
    command
        .arg("headless-run")
        .arg("--temp-path")
        .arg(temp.path().join("facefusion-temp"))
        .arg("--jobs-path")
        .arg(temp.path().join("facefusion-jobs"))
        .arg("--source-paths")
        .arg(source)
        .arg("--target-path")
        .arg(target)
        .arg("--output-path")
        .arg(export.path())
        .arg("--execution-providers")
        .arg(if requested == "default" {
            "cpu"
        } else {
            requested
        })
        .arg("--processors")
        .args(crate::facefusion_processors(&options.processor_preset));
    crate::run_stage_progress(
        &app,
        "FaceSwap processing",
        &mut command,
        Some(root.join("repo")),
        None,
        &mut log,
        JobProgressRange::new(20.0, 98.0, "Processing faces"),
    )?;
    crate::jobs::check_cancelled(&crate::CANCEL_UPSCALE)?;
    let output = export.finish()?;
    Ok(JobResult {
        output_path: output.to_string_lossy().into(),
        log,
    })
}

pub(crate) fn remove_rife_model(model: &str) -> Result<(), String> {
    if !crate::interpolation::valid_model(model) {
        return Err("Invalid RIFE model name".into());
    }
    let _operation = operation("rife")?;
    let previous = root("rife")?;
    if !previous.join("rife-ncnn-vulkan").is_file() {
        return Err(
            "Install the managed RIFE runtime in Settings before managing its models".into(),
        );
    }
    if !previous.join("models").join(model).is_dir() {
        return Err("The selected managed model is not installed".into());
    }
    let remaining: Vec<_> = model_names(&previous)
        .into_iter()
        .filter(|m| m != model)
        .collect();
    if remaining.is_empty() {
        return runtime("rife", "")?.detach();
    }
    let installation = runtime("rife", "")?.begin()?;
    let target = installation.path();
    // Replace the model set in a new generation; never delete from a running generation.
    if target.join("models").exists() {
        fs::remove_dir_all(target.join("models")).map_err(|e| e.to_string())?;
    }
    fs::create_dir(target.join("models")).map_err(|e| e.to_string())?;
    for name in remaining {
        linux_runtimes::seed(&previous, &target, &[&format!("models/{name}")])?;
    }
    fs::copy(
        previous.join("rife-ncnn-vulkan"),
        target.join("rife-ncnn-vulkan"),
    )
    .map_err(|e| e.to_string())?;
    installation.publish()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn linux_providers_and_model_names_are_explicit() {
        for p in ["default", "cpu", "cuda", "openvino"] {
            assert!(provider(p).is_ok());
        }
        for p in ["directml", "rocm", "../bad"] {
            assert!(provider(p).is_err());
        }
        assert_eq!(upstream_model("rife-v4.0").unwrap(), "rife-v4");
        assert!(upstream_model("../weights").is_err());
    }
    #[test]
    fn corrupted_downloads_cannot_activate_a_runtime() {
        let file = tempfile::NamedTempFile::new().unwrap();
        fs::write(file.path(), b"broken download").unwrap();
        assert!(verify_download(file.path(), "bad hash").is_err());
    }
    #[test]
    #[ignore = "requires XTUDIO_FACE_CUDA_PYTHON and NVIDIA hardware"]
    fn real_cuda_provider_runs_inference() {
        let python = std::env::var_os("XTUDIO_FACE_CUDA_PYTHON").expect("XTUDIO_FACE_CUDA_PYTHON");
        let output = Command::new(python)
            .args(["-c", FACE_PROBE, "cuda"])
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        assert!(String::from_utf8_lossy(&output.stdout)
            .contains("XTUDIO_PROVIDER_OK:CUDAExecutionProvider"));
    }
    #[test]
    #[ignore = "requires XTUDIO_FACE_PYTHON pointing to a verified temporary CPU environment"]
    fn real_cpu_provider_runs_inference() {
        let python = std::env::var_os("XTUDIO_FACE_PYTHON").expect("XTUDIO_FACE_PYTHON");
        let output = Command::new(python)
            .args(["-c", FACE_PROBE, "default"])
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        assert!(String::from_utf8_lossy(&output.stdout)
            .contains("XTUDIO_PROVIDER_OK:CPUExecutionProvider"));
    }
}
