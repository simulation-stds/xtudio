//! Validation and lossless intermediate-frame contracts shared by the RIFE job/tests.
use crate::RifeOptions;
use std::{fs, path::Path, process::Command};

pub(crate) fn validate(options: &RifeOptions) -> Result<(), String> {
    if ![2, 4, 8].contains(&options.multiplier) {
        return Err("Choose a 2×, 4× or 8× frame multiplier.".into());
    }
    if !options.fps.is_finite() || !(1.0..=240.0).contains(&options.fps) {
        return Err("The source frame rate must be between 1 and 240 FPS.".into());
    }
    if !options.trim_start.is_finite()
        || !options.trim_end.is_finite()
        || options.trim_start < 0.0
        || options.trim_end <= options.trim_start
    {
        return Err("Choose a nonempty video selection.".into());
    }
    if !valid_model(&options.model) {
        return Err("Choose an installed RIFE model.".into());
    }
    if options
        .device
        .as_deref()
        .is_some_and(|s| !s.is_empty() && s != "-1" && s.parse::<u32>().is_err())
    {
        return Err("Choose Auto, CPU or a detected GPU.".into());
    }
    let threads: Vec<_> = options.threads.split(':').collect();
    if !options.threads.is_empty()
        && (threads.len() != 3
            || threads
                .iter()
                .any(|s| s.parse::<u32>().map_or(true, |n| n == 0 || n > 64)))
    {
        return Err("Threads must contain three positive counts, such as 1:2:2.".into());
    }
    if !options.crf.is_empty() && options.crf.parse::<u32>().map_or(true, |v| v > 51) {
        return Err("CRF must be between 0 and 51.".into());
    }
    if !["", "slow", "medium", "fast"].contains(&options.encoder_preset.as_str()) {
        return Err("Choose slow, medium or fast encoding.".into());
    }
    Ok(())
}
pub(crate) fn sequence(
    directory: &Path,
    prefix: &str,
    first: usize,
    expected: usize,
) -> Result<(), String> {
    let count = fs::read_dir(directory)
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .filter(|e| e.path().extension().is_some_and(|x| x == "png"))
        .count();
    if count != expected {
        return Err(format!(
            "RIFE produced {count} frames; expected {expected}. No output was published."
        ));
    }
    for i in first..first + expected {
        let path = directory.join(format!("{prefix}{i:08}.png"));
        let mut header = [0; 24];
        use std::io::Read;
        let valid = fs::File::open(&path)
            .and_then(|mut f| f.read_exact(&mut header))
            .is_ok()
            && header.starts_with(b"\x89PNG\r\n\x1a\n")
            && header[12..16] == *b"IHDR";
        if !valid {
            return Err(format!("Missing or damaged RIFE frame: {}", path.display()));
        }
    }
    Ok(())
}
pub(crate) fn audio_and_video_options(command: &mut Command) {
    command.args([
        "-vf",
        "pad=ceil(iw/2)*2:ceil(ih/2)*2",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-shortest",
        "-movflags",
        "+faststart",
    ]);
}

pub(crate) fn valid_model(name: &str) -> bool {
    name.bytes()
        .next()
        .is_some_and(|c| c.is_ascii_alphanumeric())
        && !name.contains("..")
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_' || c == b'.')
}

#[cfg(test)]
mod tests {
    use super::*;
    fn options() -> RifeOptions {
        RifeOptions {
            input_path: "input.mp4".into(),
            output_name: "out.mp4".into(),
            model: "rife-v4.6".into(),
            device: None,
            multiplier: 2,
            fps: 24.0,
            crf: "18".into(),
            encoder_preset: "medium".into(),
            threads: "1:2:2".into(),
            tta_spatial: false,
            tta_temporal: false,
            uhd: false,
            trim_start: 0.0,
            trim_end: 1.0,
        }
    }
    #[test]
    fn rejects_invalid_interpolation_requests_before_processing() {
        let mut o = options();
        assert!(validate(&o).is_ok());
        for n in [0, 1, 3, 5, 7, 9] {
            o.multiplier = n;
            assert!(validate(&o).is_err());
        }
        o.multiplier = 8;
        for fps in [0.0, -1.0, f64::NAN, f64::INFINITY, 241.0] {
            o.fps = fps;
            assert!(validate(&o).is_err());
        }
        o.fps = 29.97;
        o.trim_start = 2.0;
        assert!(validate(&o).is_err());
        o.trim_start = 0.0;
        o.model = "../escape".into();
        assert!(validate(&o).is_err());
        o.model = "rife-v4.6".into();
        o.threads = "1:0:1".into();
        assert!(validate(&o).is_err());
        o.threads = "1:1:1".into();
        o.device = Some("-1".into());
        assert!(validate(&o).is_ok());
    }
    fn run(command: &mut Command) {
        let p = command.output().unwrap();
        assert!(p.status.success(), "{}", String::from_utf8_lossy(&p.stderr));
    }
    #[test]
    fn detects_missing_and_corrupt_intermediate_frames() {
        let Some(ffmpeg) = crate::find_tool("ffmpeg") else {
            return;
        };
        let temp = tempfile::tempdir().unwrap();
        run(Command::new(ffmpeg)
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
            ])
            .arg(temp.path().join("%08d.png")));
        assert!(sequence(temp.path(), "", 1, 2).is_ok());
        assert!(sequence(temp.path(), "", 1, 4).is_err());
        fs::rename(
            temp.path().join("00000002.png"),
            temp.path().join("00000003.png"),
        )
        .unwrap();
        assert!(sequence(temp.path(), "", 1, 2).is_err());
        fs::rename(
            temp.path().join("00000003.png"),
            temp.path().join("00000002.png"),
        )
        .unwrap();
        fs::write(temp.path().join("00000002.png"), b"broken").unwrap();
        assert!(sequence(temp.path(), "", 1, 2).is_err());
    }
    #[test]
    fn mp4_supports_pcm_source_audio_and_silent_video() {
        let (Some(ffmpeg), Some(ffprobe)) =
            (crate::find_tool("ffmpeg"), crate::find_tool("ffprobe"))
        else {
            return;
        };
        let temp = tempfile::tempdir().unwrap();
        for audio in [false, true] {
            let input = temp.path().join(format!("source-{audio}.mkv"));
            let output = temp.path().join(format!("export-{audio}.mp4"));
            let mut source = Command::new(&ffmpeg);
            source.args([
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=s=32x32:r=4:d=1",
            ]);
            if audio {
                source.args([
                    "-f",
                    "lavfi",
                    "-i",
                    "sine=frequency=600:duration=1",
                    "-c:a",
                    "pcm_s16le",
                ]);
            }
            source.args(["-c:v", "ffv1"]).arg(&input);
            run(&mut source);
            let mut encode = Command::new(&ffmpeg);
            encode
                .args(["-v", "error", "-i"])
                .arg(input)
                .args(["-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264"]);
            audio_and_video_options(&mut encode);
            encode.arg(&output);
            run(&mut encode);
            let result = Command::new(&ffprobe)
                .args([
                    "-v",
                    "error",
                    "-show_streams",
                    "-show_format",
                    "-of",
                    "json",
                ])
                .arg(output)
                .output()
                .unwrap();
            let value: serde_json::Value = serde_json::from_slice(&result.stdout).unwrap();
            let streams = value["streams"].as_array().unwrap();
            assert_eq!(streams.iter().any(|s| s["codec_name"] == "aac"), audio);
            let video = streams.iter().find(|s| s["codec_type"] == "video").unwrap();
            assert_eq!(video["nb_frames"], "4");
            let duration = value["format"]["duration"]
                .as_str()
                .unwrap()
                .parse::<f64>()
                .unwrap();
            assert!((duration - 1.0).abs() < 0.05);
        }
    }
    #[test]
    #[ignore = "requires XTUDIO_RIFE_PACKAGE pointing to an extracted official Linux package"]
    fn official_rife_generates_complete_2x_4x_8x_sequences() {
        let package = std::path::PathBuf::from(
            std::env::var_os("XTUDIO_RIFE_PACKAGE").expect("XTUDIO_RIFE_PACKAGE"),
        );
        let temp = tempfile::tempdir().unwrap();
        let input = temp.path().join("input");
        fs::create_dir(&input).unwrap();
        run(Command::new(crate::find_tool("ffmpeg").unwrap())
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
            ])
            .arg(input.join("frame_%08d.png")));
        let device = std::env::var("XTUDIO_RIFE_DEVICE").unwrap_or_else(|_| "-1".into());
        let mut source = input;
        for count in [4, 8, 16] {
            let output = temp.path().join(count.to_string());
            fs::create_dir(&output).unwrap();
            run(Command::new(package.join("rife-ncnn-vulkan"))
                .arg("-i")
                .arg(&source)
                .arg("-o")
                .arg(&output)
                .arg("-m")
                .arg(package.join("rife-v4.6"))
                .args(["-g", &device, "-j", "1:1:1", "-f", "%08d.png"]));
            assert!(sequence(&output, "", 1, count).is_ok());
            source = output;
        }
    }
}
