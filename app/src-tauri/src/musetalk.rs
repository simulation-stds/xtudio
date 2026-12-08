//! MuseTalk 1.5: isolated Linux CUDA runtime and video processing.
use crate::{jobs, linux_runtimes::{self,Runtime}, JobResult, OutputKind};
use serde::{Deserialize,Serialize};
use std::{fs,path::{Path,PathBuf},process::Command,sync::Mutex,time::Duration};
const RECIPE:&str="musetalk-c7513c27150a86d8c11222a5058940269fd06196-py31019-torch201-cu118-v2";
const REQS:&str=include_str!("../musetalk/requirements.txt");
const SETUP:&str=include_str!("musetalk_setup.py");
static LOCK:Mutex<()>=Mutex::new(());
fn runtime()->Result<Runtime,String>{Runtime::new("musetalk",RECIPE)}
fn root()->Result<PathBuf,String>{Ok(runtime()?.selected(&linux_runtimes::store()?.join("uninstalled/musetalk")))}
#[derive(Serialize)] #[serde(rename_all="camelCase")]
pub(crate) struct Status{installed:bool,has_files:bool,path:String}
#[tauri::command]
pub(crate) fn musetalk_status()->Result<Status,String>{let p=root()?;Ok(Status{installed:p.join(".verified").is_file()&&p.join("env/bin/python").is_file()&&p.join("repo/scripts/inference.py").is_file()&&p.join("models/musetalkV15/unet.pth").is_file(),has_files:p.is_dir(),path:p.display().to_string()})}
fn stage(app:&tauri::AppHandle,title:&str,cmd:&mut Command,log:&mut String)->Result<(),String>{crate::run_stage_with_heartbeat(app,title,cmd,None,None,log,Some(Duration::from_secs(10)),None).map_err(|e|format!("{e}\n{}",log.lines().rev().take(12).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join("\n")))}
#[tauri::command]
pub(crate) async fn manage_musetalk(app:tauri::AppHandle,uninstall:bool,job_id:Option<String>)->Result<Status,String>{jobs::spawn(job_id,move||{
 let _guard=LOCK.try_lock().map_err(|_|"MuseTalk is already in use.")?;
 if uninstall{runtime()?.detach()?;return musetalk_status()}
 let install=runtime()?.begin()?;let p=install.path();fs::write(p.join("requirements.txt"),REQS).map_err(|e|e.to_string())?;fs::write(p.join("musetalk_setup.py"),SETUP).map_err(|e|e.to_string())?;
 let uv=match linux_runtimes::previous_uv(){Some(v)=>v,None=>crate::vosr::installer(&app,p)?};let mut log=String::new();
 let mut venv=Command::new(&uv);venv.args(["venv","--managed-python","--python","3.10.19"]).arg(p.join("env"));linux_runtimes::configure_uv(&mut venv)?;stage(&app,"MuseTalk",&mut venv,&mut log)?;
 let python=p.join("env/bin/python");
 let mut torch=Command::new(&uv);torch.args(["pip","install","--python"]).arg(&python).args(["--index-url","https://download.pytorch.org/whl/cu118","torch==2.0.1+cu118","torchvision==0.15.2+cu118","torchaudio==2.0.2+cu118"]);linux_runtimes::configure_uv(&mut torch)?;stage(&app,"MuseTalk",&mut torch,&mut log)?;
 let mut deps=Command::new(&uv);deps.args(["pip","install","--python"]).arg(&python).args(["-r"]).arg(p.join("requirements.txt"));linux_runtimes::configure_uv(&mut deps)?;stage(&app,"MuseTalk",&mut deps,&mut log)?;
 let mut mmlab=Command::new(&uv);mmlab.args(["pip","install","--no-deps","--python"]).arg(&python).args(["mmpose==1.1.0","mmdet==3.1.0"]);linux_runtimes::configure_uv(&mut mmlab)?;stage(&app,"MuseTalk",&mut mmlab,&mut log)?;
 let mut mmcv=Command::new(&uv);mmcv.args(["pip","install","--no-deps","--only-binary=:all:","--python"]).arg(&python).args(["-f","https://download.openmmlab.com/mmcv/dist/cu118/torch2.0/index.html","mmcv==2.0.1"]);linux_runtimes::configure_uv(&mut mmcv)?;stage(&app,"MuseTalk",&mut mmcv,&mut log)?;
 let repo=p.join("repo");if !repo.join(".git").is_dir(){let mut clone=Command::new("git");clone.args(["clone","--no-checkout","https://github.com/TMElyralab/MuseTalk.git"]).arg(&repo);stage(&app,"MuseTalk",&mut clone,&mut log)?;}
 let mut checkout=Command::new("git");checkout.arg("-C").arg(&repo).args(["checkout","--detach","c7513c27150a86d8c11222a5058940269fd06196"]);stage(&app,"MuseTalk",&mut checkout,&mut log)?;
 let mut setup=Command::new(&python);setup.arg(p.join("musetalk_setup.py")).arg(p).env("HF_HOME",linux_runtimes::store()?.join("assets/musetalk/hf")).env("HF_HUB_DISABLE_XET","1").env("PYTHONNOUSERSITE","1").env_remove("PYTHONPATH").env_remove("PYTHONHOME");stage(&app,"MuseTalk",&mut setup,&mut log)?;linux_runtimes::require_probe(&log,&["ready","modelReady"])?;install.publish()?;musetalk_status()
 }).await}

#[derive(Deserialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct LipSyncOptions {
    input_path: String,
    audio_path: String,
    output_name: String,
    trim_start: f64,
    trim_end: f64,
}

#[tauri::command]
pub(crate) async fn run_musetalk_job(app: tauri::AppHandle, options: LipSyncOptions, job_id: Option<String>) -> Result<JobResult, String> {
    jobs::spawn(job_id, move || run_job(app, options)).await
}

fn run_job(app: tauri::AppHandle, options: LipSyncOptions) -> Result<JobResult, String> {
    use std::os::unix::fs::symlink;
    let _guard = LOCK.try_lock().map_err(|_| "MuseTalk is already in use.")?;
    jobs::reset_legacy(&crate::CANCEL_UPSCALE);
    if !musetalk_status()?.installed { return Err("Install MuseTalk in Settings → Tool catalog → Video.".into()); }
    let video = Path::new(&options.input_path);
    let audio = Path::new(&options.audio_path);
    if !video.is_file() || !audio.is_file() { return Err("Choose an existing video and audio file.".into()); }
    let v = crate::probe_video(options.input_path.clone())?;
    let a = crate::probe_audio(options.audio_path.clone())?;
    if !options.trim_start.is_finite() || !options.trim_end.is_finite() || options.trim_start < 0.0 || options.trim_end <= options.trim_start || options.trim_end > v.duration + 0.05 {
        return Err("Choose a valid video range.".into());
    }
    let duration = (options.trim_end.min(v.duration) - options.trim_start).max(0.0);
    if duration < 0.1 || !a.duration.is_finite() || a.duration <= 0.0 { return Err("Choose a valid video range and audio track.".into()); }
    if duration > 30.0 { return Err("Choose a video range of at most 30 seconds for MuseTalk.".into()); }
    let ffmpeg = crate::find_tool("ffmpeg").ok_or("FFmpeg is required for Lip Sync.")?;
    let lease = crate::scratch::configured()?;
    let temp = tempfile::Builder::new().prefix("lip-sync-").tempdir_in(lease.path()).map_err(|e|e.to_string())?;
    let dir = temp.path(); let runtime = root()?; let repo = runtime.join("repo");
    for (from,to) in [(repo.join("scripts"),"scripts"),(repo.join("musetalk"),"musetalk"),(runtime.join("models"),"models")] {
        symlink(from,dir.join(to)).map_err(|e|e.to_string())?;
    }
    let mut log=String::new();
    let mut video_cmd=Command::new(&ffmpeg);
    video_cmd.args(["-nostdin","-v","error","-y","-ss",&options.trim_start.to_string(),"-i"]).arg(video).args(["-t",&duration.to_string(),"-an","-vf","fps=25","-c:v","libx264","-preset","fast","-crf","18"]).arg(dir.join("input.mp4"));
    stage(&app,"MuseTalk",&mut video_cmd,&mut log)?;
    let mut audio_cmd=Command::new(&ffmpeg);
    audio_cmd.args(["-nostdin","-v","error","-y","-i"]).arg(audio).args(["-t",&duration.to_string(),"-vn","-af","apad","-ac","1","-ar","24000","-c:a","pcm_s16le"]).arg(dir.join("audio.wav"));
    stage(&app,"MuseTalk",&mut audio_cmd,&mut log)?;
    fs::write(dir.join("config.yaml"),"task:\n  video_path: input.mp4\n  audio_path: audio.wav\n  result_name: synced.mp4\n").map_err(|e|e.to_string())?;
    crate::audio_generation_session::shutdown();
    let mut run=Command::new(runtime.join("env/bin/python"));
    run.current_dir(dir).args(["-c","import sys,runpy;sys.path.insert(0,'musetalk/utils');runpy.run_module('scripts.inference',run_name='__main__')","--inference_config","config.yaml","--result_dir","results","--unet_model_path","models/musetalkV15/unet.pth","--unet_config","models/musetalkV15/musetalk.json","--version","v15","--use_float16","--batch_size","1"]).env("TORCH_HOME",runtime.join("torch-cache")).env("HF_HUB_OFFLINE","1").env("PYTHONNOUSERSITE","1").env("TMPDIR",dir).env("TMP",dir).env("TEMP",dir).env_remove("PYTHONPATH").env_remove("PYTHONHOME");
    stage(&app,"MuseTalk",&mut run,&mut log)?;
    let result=dir.join("results/v15/synced.mp4");
    if !result.is_file() { return Err(format!("MuseTalk did not create a video. {}",log.lines().rev().take(6).collect::<Vec<_>>().join(" "))); }
    let video_info=crate::probe_video(result.to_string_lossy().to_string())?;
    if (video_info.duration-duration).abs()>0.12 {return Err("MuseTalk produced an incomplete video; no output was saved.".into());}
    let name=crate::safe_output_filename(&options.output_name,"lip-sync.mp4");
    let name=Path::new(&name).with_extension("mp4");
    let destination=crate::output_dir_for(OutputKind::Video,"lipsync")?.join(name);
    let output=crate::exports::ExportFile::new(destination)?;
    let mut mux=Command::new(&ffmpeg);
    mux.args(["-nostdin","-v","error","-y","-i"]).arg(&result).args(["-i"]).arg(dir.join("audio.wav")).args(["-map","0:v:0","-map","1:a:0","-c:v","copy","-c:a","aac","-b:a","192k","-t",&duration.to_string(),"-movflags","+faststart"]).arg(output.path());
    stage(&app,"MuseTalk",&mut mux,&mut log)?;
    let saved=output.finish()?;
    Ok(JobResult{output_path:saved.to_string_lossy().into(),log})
}
