use crate::{JobProgressRange, JobResult};
use serde::Deserialize;
use std::path::PathBuf;

const UNSUPPORTED: &str = "FlashVSR is available on Linux with NVIDIA CUDA.";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Options {
    input_path: String,
    output_name: String,
    width: u32,
    height: u32,
    device: String,
    decoding: String,
    trim_start: f64,
    trim_end: f64,
}

#[tauri::command]
pub(crate) async fn install_flashvsr(
    app: tauri::AppHandle,
    weights_folder: Option<PathBuf>,
    job_id: Option<String>,
) -> Result<(), String> {
    crate::jobs::spawn(job_id, move || {
        #[cfg(target_os = "linux")]
        return linux::install(&app, weights_folder.as_deref());
        #[cfg(not(target_os = "linux"))]
        {
            let _ = (app, weights_folder);
            Err(UNSUPPORTED.into())
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn run_flashvsr_job(
    app: tauri::AppHandle,
    options: Options,
    job_id: Option<String>,
) -> Result<JobResult, String> {
    crate::jobs::spawn(job_id, move || {
        #[cfg(target_os = "linux")]
        return linux::export(&app, options);
        #[cfg(not(target_os = "linux"))]
        {
            let _ = (app, options);
            Err(UNSUPPORTED.into())
        }
    })
    .await
}

pub(crate) fn ready_path() -> Option<PathBuf> {
    #[cfg(target_os = "linux")]
    return linux::ready_path();
    #[cfg(not(target_os = "linux"))]
    None
}

pub(crate) fn preview(
    app: &tauri::AppHandle,
    path: &std::path::Path,
    frame_time: f64,
    device: &str,
    temp: &std::path::Path,
    progress: JobProgressRange,
) -> Result<PathBuf, String> {
    #[cfg(target_os = "linux")]
    return linux::preview(app, path, frame_time, device, temp, progress);
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (app, path, frame_time, device, temp, progress);
        Err(UNSUPPORTED.into())
    }
}

#[cfg(target_os = "linux")]
mod linux {
    use super::*;
    use crate::{linux_runtimes as runtime, CANCEL_UPSCALE};
    use sha2::{Digest, Sha256};
    use std::{fs, io, path::Path, process::Command, time::Duration};

    const SOURCE_URL: &str = "https://codeload.github.com/OpenImagingLab/FlashVSR_Plus/tar.gz/b515ffc6dba57fdc9ad84c66cadd87d05f27590a";
    const SOURCE_SIZE: u64 = 8_904_334;
    const SOURCE_HASH: &str = "b56ccce7901cdbc6903b05b377966066e6bc8f0e1d4b65738f01089d43698739";
    const MODEL_URL: &str = "https://huggingface.co/JunhaoZhuang/FlashVSR-v1.1/resolve/2aa7e1f3ab50e743537d1eca243fb0bff442b336";
    const WEIGHTS: &[(&str, u64, &str)] = &[
        (
            "diffusion_pytorch_model_streaming_dmd.safetensors",
            5_676_070_392,
            "bd28180edcf3446c028e32fc6b731a80bf7e4da2ab4caac3186b9499964d37be",
        ),
        (
            "LQ_proj_in.ckpt",
            575_694_948,
            "d6d011cdaaba6a52645086caa08fa04124e746f6ca568140a24007591142bfd2",
        ),
        (
            "TCDecoder.ckpt",
            189_018_333,
            "e224bdcf2f52745cbf4d393ff5374c2ba09e90285d5d19062d2bf63b915b6161",
        ),
    ];
    const REQUIREMENTS: &str = "einops==0.8.2\nimageio==2.37.2\nimageio-ffmpeg==0.6.0\nnumpy==2.2.6\nopencv-python-headless==4.12.0.88\nPillow==12.1.1\nsafetensors==0.5.3\ntqdm==4.70.1\n";
    const WORKER: &str = include_str!("flashvsr_worker.py");
    const MAX_DIMENSION: u32 = 8192;

    fn recipe() -> String {
        format!(
            "flashvsr-v1.1\n{}\n{SOURCE_HASH}\n{WEIGHTS:?}\n{REQUIREMENTS}\n{WORKER}",
            runtime::cuda_python_recipe()
        )
    }

    pub(super) fn ready_path() -> Option<PathBuf> {
        let root = runtime::Runtime::new("flashvsr", &recipe())
            .ok()?
            .selected(Path::new(""));
        (root.is_absolute()
            && root.join(".verified").is_file()
            && root.join("env/bin/python").is_file()
            && root.join("worker.py").is_file()
            && root.join("code/inference/pipeline.py").is_file()
            && WEIGHTS
                .iter()
                .all(|(name, size, _)| has_size(&root.join("weights").join(name), *size)))
        .then_some(root)
    }

    fn has_size(path: &Path, size: u64) -> bool {
        fs::metadata(path).is_ok_and(|entry| entry.is_file() && entry.len() == size)
    }

    fn verified(path: &Path, size: u64, hash: &str) -> Result<bool, String> {
        if !has_size(path, size) {
            return Ok(false);
        }
        let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
        let mut digest = Sha256::new();
        io::copy(&mut file, &mut digest).map_err(|e| e.to_string())?;
        Ok(format!("{:x}", digest.finalize()) == hash)
    }

    fn stage(
        app: &tauri::AppHandle,
        label: &str,
        cmd: &mut Command,
        log: &mut String,
    ) -> Result<(), String> {
        crate::run_stage_with_heartbeat(
            app,
            label,
            cmd,
            None,
            None,
            log,
            Some(Duration::from_secs(8)),
            None,
        )
    }

    fn download(
        app: &tauri::AppHandle,
        url: &str,
        path: &Path,
        size: u64,
        hash: &str,
        log: &mut String,
    ) -> Result<(), String> {
        if verified(path, size, hash)? {
            return Ok(());
        }
        let part = path.with_extension("download");
        if !has_size(&part, size) {
            let curl = crate::find_tool("curl").ok_or("Install curl to download FlashVSR.")?;
            let mut command = Command::new(curl);
            command
                .args([
                    "--fail",
                    "--location",
                    "--silent",
                    "--show-error",
                    "--retry",
                    "2",
                    "--connect-timeout",
                    "20",
                    "--speed-time",
                    "90",
                    "--speed-limit",
                    "1024",
                    "--continue-at",
                    "-",
                    "--max-filesize",
                ])
                .arg(size.to_string())
                .arg("--output")
                .arg(&part)
                .arg(url);
            stage(app, "FlashVSR download", &mut command, log)?;
        }
        if !verified(&part, size, hash)? {
            fs::remove_file(&part).ok();
            return Err(format!(
                "FlashVSR download failed verification: {}",
                path.display()
            ));
        }
        fs::rename(&part, path).map_err(|e| e.to_string())
    }

    pub(super) fn install(app: &tauri::AppHandle, imports: Option<&Path>) -> Result<(), String> {
        if !cfg!(target_arch = "x86_64") {
            return Err(UNSUPPORTED.into());
        }
        if crate::detect_cuda_devices()?.is_empty() {
            return Err("FlashVSR needs an NVIDIA CUDA device. Check the NVIDIA driver and Settings → Devices.".into());
        }
        let mut log = String::new();
        let install = runtime::Runtime::new("flashvsr", &recipe())?.begin()?;
        let root = install.path();
        let archive = root.join("upstream.tar.gz");
        download(
            app,
            SOURCE_URL,
            &archive,
            SOURCE_SIZE,
            SOURCE_HASH,
            &mut log,
        )?;
        let code = root.join("code");
        fs::create_dir_all(&code).map_err(|e| e.to_string())?;
        let tar = crate::find_tool("tar").ok_or("Install tar to extract the FlashVSR runtime.")?;
        stage(
            app,
            "Extracting FlashVSR",
            Command::new(tar)
                .arg("-xzf")
                .arg(&archive)
                .arg("-C")
                .arg(&code)
                .arg("--strip-components=1"),
            &mut log,
        )?;
        runtime::atomic(&root.join("requirements.txt"), REQUIREMENTS.as_bytes())?;
        runtime::atomic(&root.join("worker.py"), WORKER.as_bytes())?;
        let weights = root.join("weights");
        fs::create_dir_all(&weights).map_err(|e| e.to_string())?;
        for &(name, size, hash) in WEIGHTS {
            crate::jobs::check_cancelled(&CANCEL_UPSCALE)?;
            let target = weights.join(name);
            if !verified(&target, size, hash)? {
                let shared = runtime::store()?.join("assets/sha256").join(hash);
                if verified(&shared, size, hash)? {
                    let staged = tempfile::tempdir_in(&weights).map_err(|e| e.to_string())?;
                    let link = staged.path().join(name);
                    fs::hard_link(&shared, &link).map_err(|e| e.to_string())?;
                    fs::rename(link, &target).map_err(|e| e.to_string())?;
                    continue;
                } else if let Some(folder) = imports {
                    let source = folder.join(name);
                    if !verified(&source, size, hash)? {
                        return Err(format!(
                            "Choose a folder containing the verified FlashVSR v1.1 weight {name}."
                        ));
                    }
                    fs::copy(source, &target).map_err(|e| e.to_string())?;
                } else {
                    download(
                        app,
                        &format!("{MODEL_URL}/{name}?download=true"),
                        &target,
                        size,
                        hash,
                        &mut log,
                    )?;
                }
            }
            runtime::seal_weight(&target)?;
        }
        runtime::install_cuda_python(app, root, "FlashVSR", &mut log)?;
        let mut probe_log = String::new();
        stage(
            app,
            "Checking FlashVSR CUDA",
            worker(root, "").arg("--probe"),
            &mut probe_log,
        )?;
        runtime::require_probe(&probe_log, &["cuda", "triton"])?;
        crate::jobs::check_cancelled(&CANCEL_UPSCALE)?;
        install.publish()?;
        Ok(())
    }

    fn worker(root: &Path, device: &str) -> Command {
        let mut command = Command::new(root.join("env/bin/python"));
        command
            .arg("-u")
            .arg(root.join("worker.py"))
            .env("PYTHONDONTWRITEBYTECODE", "1")
            .env("CUDA_DEVICE_ORDER", "PCI_BUS_ID")
            .env("TRITON_CACHE_DIR", root.join("triton-cache"))
            .env("PYTORCH_ALLOC_CONF", "expandable_segments:True")
            .env("OPENBLAS_NUM_THREADS", "1")
            .env("OMP_NUM_THREADS", "2");
        if !device.is_empty() {
            command.env("CUDA_VISIBLE_DEVICES", device);
        }
        command
    }

    struct RenderRequest<'a> {
        input: &'a Path,
        folder: &'a Path,
        start: f64,
        end: f64,
        width: u32,
        height: u32,
        device: &'a str,
        decoding: &'a str,
    }

    fn run_inference(
        app: &tauri::AppHandle,
        ffmpeg: &str,
        request: RenderRequest<'_>,
        stage_name: &str,
        log: &mut String,
        progress: JobProgressRange,
    ) -> Result<PathBuf, String> {
        let root = ready_path().ok_or("Install FlashVSR in Settings → Video.")?;
        let trimmed = request.folder.join("flash-source.mp4");
        let intermediate = request.folder.join("flash-restored.mp4");
        let duration = (request.end - request.start).to_string();
        let mut clip = Command::new(ffmpeg);
        clip.args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-threads",
            "2",
            "-ss",
        ])
        .arg(request.start.to_string())
        .arg("-i")
        .arg(request.input)
        .args([
            "-t",
            &duration,
            "-map",
            "0:v:0",
            "-an",
            "-sn",
            "-map_metadata",
            "-1",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-qp",
            "0",
            "-threads",
            "2",
            "-pix_fmt",
            "yuv444p",
        ])
        .arg(&trimmed);
        stage(app, stage_name, &mut clip, log)?;
        let mut command = worker(&root, request.device);
        command
            .arg("--input")
            .arg(&trimmed)
            .arg("--output")
            .arg(&intermediate)
            .arg("--width")
            .arg(request.width.to_string())
            .arg("--height")
            .arg(request.height.to_string())
            .args(["--decoding", request.decoding])
            .env("IMAGEIO_FFMPEG_EXE", ffmpeg);
        let mut inference_log = String::new();
        let result = crate::run_stage_with_heartbeat(
            app,
            stage_name,
            &mut command,
            None,
            None,
            &mut inference_log,
            Some(Duration::from_secs(8)),
            Some(progress),
        );
        log.push_str(&inference_log);
        if let Err(error) = result {
            if inference_log.contains("CUDA out of memory") {
                return Err("FlashVSR ran out of GPU memory. Choose a smaller output size or Segmented decoding.".into());
            }
            return Err(error);
        }
        Ok(intermediate)
    }

    fn crop(width: u32, height: u32) -> String {
        format!("crop={width}:{height}:0:0:exact=1,setsar=1")
    }

    pub(super) fn export(app: &tauri::AppHandle, options: Options) -> Result<JobResult, String> {
        if !(1..=MAX_DIMENSION).contains(&options.width)
            || !(1..=MAX_DIMENSION).contains(&options.height)
            || !options.trim_start.is_finite()
            || !options.trim_end.is_finite()
            || options.trim_start < 0.0
            || options.trim_start >= options.trim_end
            || !matches!(options.decoding.as_str(), "full" | "segmented")
            || !crate::valid_cuda_device(&options.device)
        {
            return Err(
                "Choose valid FlashVSR output dimensions, decoding, and video timing.".into(),
            );
        }
        let _guard = crate::realesrgan::lock()?;
        crate::jobs::reset_legacy(&CANCEL_UPSCALE);
        crate::jobs::check_cancelled(&CANCEL_UPSCALE)?;
        let ffmpeg = crate::find_tool("ffmpeg").ok_or("FFmpeg was not found.")?;
        let source = Path::new(&options.input_path);
        if !source.is_file() {
            return Err("Input video does not exist.".into());
        }
        let lease = crate::scratch::configured()?;
        let tmp = tempfile::Builder::new()
            .prefix("flashvsr_")
            .tempdir_in(lease.path())
            .map_err(|e| e.to_string())?;
        let stage_name = "FlashVSR";
        let mut log = String::new();
        let intermediate = run_inference(
            app,
            &ffmpeg,
            RenderRequest {
                input: source,
                folder: tmp.path(),
                start: options.trim_start,
                end: options.trim_end,
                width: options.width,
                height: options.height,
                device: &options.device,
                decoding: &options.decoding,
            },
            stage_name,
            &mut log,
            JobProgressRange::new(5.0, 90.0, "Restoring video"),
        )?;
        let destination = crate::output_dir_for(crate::OutputKind::Video, "upscale")?.join(
            crate::output_video_name(&options.output_name, "flashvsr.mp4"),
        );
        let output = crate::exports::ExportFile::new(destination)?;
        let pixel_format = if options.width % 2 == 0 && options.height % 2 == 0 {
            "yuv420p"
        } else {
            "yuv444p"
        };
        let duration = (options.trim_end - options.trim_start).to_string();
        let mut encode = Command::new(&ffmpeg);
        encode
            .args(["-loglevel", "error", "-y", "-threads", "2", "-i"])
            .arg(&intermediate)
            .arg("-ss")
            .arg(options.trim_start.to_string())
            .arg("-i")
            .arg(source)
            .args(["-map", "0:v:0", "-map", "1:a:0?", "-t", &duration, "-vf"])
            .arg(crop(options.width, options.height))
            .args([
                "-c:v",
                "libx264",
                "-crf",
                "18",
                "-preset",
                "medium",
                "-threads",
                "2",
                "-pix_fmt",
                pixel_format,
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-movflags",
                "+faststart",
            ])
            .arg(output.path());
        crate::run_stage_progress(
            app,
            stage_name,
            &mut encode,
            None,
            None,
            &mut log,
            JobProgressRange::new(91.0, 99.0, "Encoding MP4"),
        )?;
        let metadata = crate::probe_video(output.path().to_string_lossy().to_string())?;
        if (metadata.width, metadata.height)
            != (u64::from(options.width), u64::from(options.height))
        {
            return Err("FlashVSR output dimensions did not match the requested export.".into());
        }
        crate::jobs::check_cancelled(&CANCEL_UPSCALE)?;
        let final_path = output.finish()?;
        Ok(JobResult {
            output_path: final_path.to_string_lossy().into(),
            log,
        })
    }

    pub(super) fn preview(
        app: &tauri::AppHandle,
        path: &Path,
        frame_time: f64,
        device: &str,
        temp: &Path,
        progress: JobProgressRange,
    ) -> Result<PathBuf, String> {
        let ffmpeg = crate::find_tool("ffmpeg").ok_or("FFmpeg was not found.")?;
        let info = crate::probe_video(path.to_string_lossy().into())?;
        let (w, h) = if info.rotation.rem_euclid(180) == 90 {
            (info.height, info.width)
        } else {
            (info.width, info.height)
        };
        let factor = (1280.0 / w.max(h).max(1) as f64).min(4.0);
        let width = ((w as f64) * factor).round().max(1.0) as u32;
        let height = ((h as f64) * factor).round().max(1.0) as u32;
        let frame_time = frame_time.min((info.duration - 1.0 / info.fps.max(1.0)).max(0.0));
        let start = (frame_time - 0.25).max(0.0);
        let end = (frame_time + 0.25).min(info.duration);
        let mut log = String::new();
        let restored = run_inference(
            app,
            &ffmpeg,
            RenderRequest {
                input: path,
                folder: temp,
                start,
                end,
                width,
                height,
                device,
                decoding: "segmented",
            },
            "Model Compare",
            &mut log,
            progress,
        )?;
        let output = temp.join("flash-preview.png");
        let mut command = Command::new(&ffmpeg);
        command
            .args(["-loglevel", "error", "-y", "-ss"])
            .arg((frame_time - start).to_string())
            .arg("-i")
            .arg(restored)
            .arg("-vf")
            .arg(crop(width, height))
            .args(["-frames:v", "1", "-threads", "1", "-update", "1"])
            .arg(&output);
        stage(app, "Model Compare", &mut command, &mut log)?;
        if !output.is_file() {
            return Err("FlashVSR did not produce the current-frame preview.".into());
        }
        Ok(output)
    }
}
