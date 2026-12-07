# Local audio generation

Open **Audio → Generate → Generate voice** for Qwen3-TTS, or **Audio → Generate → Sound effects** for Stable Audio Open Small. Both reuse the WAN/FLUX prompt composer, shared inspector, job alerts, activity log, audio ruler and playback controls.

## Setup

Install, repair and uninstall models under **Settings → Tool catalog → Audio → Generative**. Editing tools remain under Audio → Editing. This integration currently supports Linux x86-64 with an NVIDIA CUDA GPU. Windows and CPU inference are not supported by this installer.

The default Qwen variant is **0.6B CustomVoice**, using BF16, PyTorch SDPA, batch size one, and four CPU threads. It provides nine preset voices and ten languages plus automatic language selection. Its person button explains that voice instructions require 1.7B CustomVoice. Optional variants are installed individually: 0.6B/1.7B Base for cloning, 1.7B CustomVoice for instructed presets, and 1.7B VoiceDesign for a described voice. The default 0.6B preset, 0.6B/1.7B Base cloning and 1.7B VoiceDesign have been exercised on an RTX 4070 Laptop GPU. The optional 1.7B CustomVoice model still needs separate GPU evaluation.

Stable Audio uses **Open Small**, FP16, eight pingpong steps, CFG 1.0, batch size one, and the standard 524,288-sample generation window. The requested 1–11-second output is trimmed from that window. Takes run sequentially, with one seed per take. English prompts produce stereo 44.1 kHz PCM16 WAV files. Qwen produces mono 24 kHz PCM16 WAV files. Qwen splits longer text into bounded segments with a 256-codec-token budget per segment to retain the tested memory settings.

Stable Audio requires accepting its [model conditions](https://huggingface.co/stabilityai/stable-audio-open-small). Its settings detail view accepts a Hugging Face read token and shares the existing WhisperX credential service. Remembered credentials use the OS keyring; session credentials remain in memory. Tokens are never written to projects, commands or logs.

## Voice references and samples

Clone Voice uses the composer folder button to choose a reference. Playback and a waveform sit below the composer; the person button opens the spoken reference transcript. References must be 0.5–30 seconds long and are normalized with FFmpeg before inference. A portable copy is included in the generated project. The main prompt is the new text to speak.

Preset choices have local sample playback using the exact shared English test script supplied by the user. The first request generates the full script using the selected preset model; later requests reuse a versioned sample cache for that model and voice. The compact player draws peaks from the decoded WAV, shows a moving playhead, supports seeking and pause/resume, and stops another preset sample when one starts. Samples are profile data, not exported audio projects. Their actual duration follows the speaker’s delivery. A request-local generation budget allows the full sample without changing normal generation settings. Voice design requires a description in the person-button popover. Temperature, top-p and repetition penalty live in the approved advanced-settings popover; blank fields use model defaults.

## Results and projects

Each successful job atomically publishes a folder under the configured Audio output directory, containing named WAV files and `project.audio-generation.json`. Multi-take WAVs include numbered take suffixes. The project stores the prompt, selected model, controls, seeds and adjacent audio references. It does not contain model weights or credentials.

Use **Open project…** in the matching generation tool to restore its controls and audio. **Save project…** copies the project and its WAVs to a chosen folder. Existing exports are preserved with a new folder name if necessary. Projects remain playable after model uninstall; generating again requires reinstalling the model. Take selection previews one WAV at a time.

Jobs use the existing progress, cancellation and completion-sound system. Cancelled or failed generation does not publish a result folder. Qwen keeps one worker and its model loaded while Generate voice remains active. Repeated jobs with the same model reuse that worker. Switching tools or model variants releases an idle worker immediately; an in-flight job finishes and then unloads if the user has left. Cancellation, inference failures, repair/uninstall and app exit stop the affected worker. Stable Audio stays process-per-job. The session script is versioned separately from installed model recipes, so enabling warm inference preserves existing verified installations. Generated PCM16 WAVs use the playback streamer directly, preserving the editing workspace’s temporary preview source.

## Runtime storage

Linux installs use the shared runtime store described in [WORKSPACE.md](WORKSPACE.md#shared-linux-tool-installations). Compatibility keys include the variant, pinned requirements and worker source. Setup downloads pinned checkpoint revisions into the shared Hugging Face cache, verifies model files and CUDA availability, then publishes a checked generation. Repair prepares another generation beside the working one. Uninstall detaches this checkout/profile and retains files shared with other profiles. Mutable voice samples are profile data.

Python recipes use the tested Qwen 3.12.12/PyTorch 2.8 CUDA 12.6 and Stable Audio 3.10.19/PyTorch 2.7.1 CUDA 12.6 environments. The Stable Audio recipe includes Lightning and TorchMetrics because the upstream inference imports require them.

## Approved design and validation

- [Voice preset](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=771-35750), [cloning](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=771-35961), [sound effects](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=771-36353).
- [Voice samples](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=800-37695), [advanced settings](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=800-37650), [result review](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=796-37437).
- [Qwen setup detail](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=795-37260), [model access](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=775-36660). Audio Editing/Generative tabs follow the user's explicit implementation request.

Private validation artifacts live in `private-test-evidence/audio-generative/`. Native command tests cover CUDA generation, distinct takes, project copying/reopening, repair/uninstall/reinstall, playback access without models, and cancellation. UI checks at 1600×1000 and 1280×800 use Chromium with commands forwarded to the real Linux Tauri backend; the native bridge cannot capture Linux compositor contents in this session. Platform-specific native screenshots and Windows remain unverified. Automated quality checks establish file validity and intelligibility/semantic matches, not a listening-based naturalness rating.

## Audio comparison and designed voice reuse

Choose **Compare audio…** in the voice or sound-effects inspector. It opens the shared image-model comparison dialog pattern above the current tool. Select models A and B, enter one prompt in the WAN/FLUX composer, and generate both candidates sequentially. The dialog starts with the tool's current prompt and inherits its language, speaker, cloning reference/transcript, voice description and advanced settings. Each candidate uses one take. Different models use the same seed (0 when the tool seed is random); comparing a model with itself uses the next seed for B. Cloning compares Base 0.6B and 1.7B; presets compare CustomVoice sizes; VoiceDesign and Stable Audio can generate two samples with their available variant. Both selected models are checked before generation; missing setup links back to Settings → Audio → Generative.

Each waveform uses the shared independent stem switch. Both candidates share one playback clock, seeking ruler, playback speed, loop setting and master mute. A shorter source ends at its own duration; it is not stretched. Save project copies the WAVs beside a portable `project.audio-comparison.json`; Open project restores sources, switches, speed and loop. Closing the dialog returns to the current tool. Generated results use the existing `MediaSourceBar` and `SecondaryButton` for Back to tool.

VoiceDesign uses the approved compact person-icon popover for voice traits and emotion/delivery in one description. After generation, **Use for cloning** carries the generated WAV, its exact spoken text and language into Clone Voice, clears the new speech prompt, and prefers installed Base 1.7B, falling back to Base 0.6B. References must be 0.5–30 seconds. Missing model setup stays in Settings → Audio → Generative. Prompted emotions are qualitative model instructions, not calibrated emotion sliders. Cloning Base does not accept a separate delivery-instruction argument.

The approved frames are recorded in [DESIGN.md](../DESIGN.md). The flow reuses `AudioStemTracks`, `AudioTransport`, `WorkspaceInspector`, the shared popovers and the WAN/FLUX `GenerativePromptBox`.

The prompt model picker switches compatible variants for the selected voice mode: 0.6B/1.7B CustomVoice for presets, 0.6B/1.7B Base for cloning, and VoiceDesign for design. It contains no model-management entry; setup remains in Settings → Audio → Generative. Generative audio field and popover titles use the shared information icons and respect Show info icons.
