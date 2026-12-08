# Local audio generation

Open **Audio → Generate → Generate voice** for Qwen3-TTS, or **Audio → Generate → Sound effects** for Stable Audio Open Small. Both reuse the WAN/FLUX prompt composer, shared inspector, job alerts, activity log, audio ruler and playback controls.

## Setup

Install, repair and uninstall models under **Settings → Tool catalog → Audio**, alongside the editing tools. This integration currently supports Linux x86-64 with an NVIDIA CUDA GPU. Windows and CPU inference are not supported by this installer.

The default Qwen variant is **0.6B CustomVoice**, using BF16, PyTorch SDPA, batch size one, and four CPU threads. It provides nine preset voices and ten languages plus automatic language selection. Its person button explains that voice instructions require 1.7B CustomVoice. Optional variants are installed individually: 0.6B/1.7B Base for cloning, 1.7B CustomVoice for instructed presets, and 1.7B VoiceDesign for a described voice. The default 0.6B preset, 0.6B/1.7B Base cloning and 1.7B VoiceDesign have been exercised on an RTX 4070 Laptop GPU. The optional 1.7B CustomVoice model still needs separate GPU evaluation.

Stable Audio uses **Open Small**, FP16, eight pingpong steps, CFG 1.0, batch size one, and the standard 524,288-sample generation window. The requested 1–11-second output is trimmed from that window. Takes run sequentially, with one seed per take. English prompts produce stereo 44.1 kHz PCM16 WAV files. Qwen produces mono 24 kHz PCM16 WAV files. Qwen splits longer text into bounded segments with a 256-codec-token budget per segment to retain the tested memory settings.

Stable Audio requires accepting its [model conditions](https://huggingface.co/stabilityai/stable-audio-open-small). Add the shared Hugging Face read token under Settings → Preferences, below Show info icons. Both Stable Audio and speaker diarization use the existing credential service. Remembered credentials use the OS keyring; session credentials remain in memory. Tokens are never written to projects, commands or logs.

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
- [Qwen setup detail](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=795-37260), [model access](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=775-36660). All audio models share one Audio catalog.

Private validation artifacts live in `private-test-evidence/audio-generative/`. Native command tests cover CUDA generation, distinct takes, project copying/reopening, repair/uninstall/reinstall, playback access without models, and cancellation. UI checks at 1600×1000 and 1280×800 use Chromium with commands forwarded to the real Linux Tauri backend; the native bridge cannot capture Linux compositor contents in this session. Platform-specific native screenshots and Windows remain unverified. Automated quality checks establish file validity and intelligibility/semantic matches, not a listening-based naturalness rating.

## Saved voices and generated audio library

The right sidebar shows generated results for the current tool category: Voice or Sound effects. Each result includes its prompt and duration, grouped under sticky date dividers. New task clears the current workspace while keeping saved projects in the library. Selecting an entry restores its project and selected take for playback. Newly completed jobs are registered automatically. Existing projects in the configured audio output folder are discovered, and explicitly opened or saved projects are remembered. Missing or invalid projects are skipped.

**Save voice…** stores an owned 24 kHz mono reference and its transcript, language and name in the current profile. Clone references may be saved before generation; VoiceDesign results can be saved after generation. References must be 0.5–30 seconds. Saved voices survive restarts and appear in separate Cloned and Created groups above Preset voices in the same dropdown. Selecting a saved voice opens Clone Voice with its owned reference and transcript, preferring installed Base 1.7B and falling back to Base 0.6B. Saved voices do not require retraining.

Advanced settings use the shared sliders: Temperature 0.1–2.0, Top-p 0.1–1.0, Repetition penalty 1.0–2.0, each in 0.05 steps. Unset values use model defaults; Reset clears all three. Help appears only when hovering the icon, above popovers. Popover triggers contain no duplicate info icon.

Playback settings and Play selection only are available only in the bottom-right gear. Fullscreen controls are removed from audio playback. Preset samples, references and result waveforms dim the unplayed part. The generative audio comparison feature has been removed; existing exported media is retained.

VoiceDesign uses the approved compact person-icon popover for voice traits and emotion/delivery in one description. After generation, **Use for cloning** carries the generated WAV, its exact spoken text and language into Clone Voice, clears the new speech prompt, and prefers installed Base 1.7B, falling back to Base 0.6B. References must be 0.5–30 seconds. Missing model setup stays in Settings → Tool catalog → Audio. Prompted emotions are qualitative model instructions, not calibrated emotion sliders. Cloning Base does not accept a separate delivery-instruction argument.

The approved frames are recorded in [DESIGN.md](../DESIGN.md). The flow reuses `AudioStemTracks`, `AudioTransport`, `WorkspaceInspector`, the shared popovers and the WAN/FLUX `GenerativePromptBox`.

The prompt model picker switches compatible variants for the selected voice mode: 0.6B/1.7B CustomVoice for presets, 0.6B/1.7B Base for cloning, and VoiceDesign for design. It contains no model-management entry; setup remains in Settings → Tool catalog → Audio. Generative audio field and popover titles use the shared information icons and respect Show info icons.

The library groups each generated project into one row, with duration and `YY/MM/DD` date; sound effects show a variation count. Multi-take projects open as stacked waveforms with the existing stem switches, one shared ruler and transport. Enabled variations are heard together and included in Save Project. Saving with none enabled is blocked; selected-only copies preserve seeds and reopen without the excluded WAVs. The automatically exported source project remains unchanged. Advanced Qwen sliders display 0.90 / 1.00 / 1.05 when no override is supplied; Reset clears overrides.

Qwen Settings lists all five variants in a RIFE-style family; each has its own installed status and management page. The workspace setup action opens the exact required variant. Audio playback speed is a 0.5–2× slider (0.05 steps); RIFE review uses a 0.25–1× slider. The duration icon is Timer. The shared Hugging Face field explains read-only access in its tooltip and saves to the system credential store; existing credentials are retained until replaced or removed.

## Voice-to-voice

Voice-to-voice accepts audio or video. Selecting a source prepares it for an explicit Process action. Processing runs Bandit v2 to isolate dialogue, DeepFilterNet to clean it, WhisperX to transcribe it, and SenseVoice to analyze delivery. The transcript is read-only in the composer and appears in a captions-style sidebar for correction and approval before generation. Bandit, DeepFilterNet, and SenseVoice are managed in Settings → Tool catalog → Audio. The original recording and the cleaned dialogue are copied into generated projects so they remain available after temporary files are cleared.

Qwen generates speech in timed phrases. When a phrase does not fit its original slot, the worker limits speed-up and carries the excess into the following slot instead of cutting speech. The saved project records the largest start shift and output duration; the workspace reports a meaningful shift or extension. This can change synchronization with the original video. SenseVoice provides broad source analysis; emotion labels may be absent, and Base voice cloning cannot accept emotion instructions directly.

Voice preparation, transcription and worker temporary files use the configured temporary folder. The application also selects that folder before desktop initialization, so the system temporary directory does not have to hold the workflow's files. The configured folder itself still needs sufficient space.

### Phoneme alignment and Lip Sync

For English voice-to-voice, the optional Phoneme alignment runtime in Settings → Tool catalog → Audio aligns the cleaned source and synthesized phrases and applies a bounded time map to the complete generated audio. When alignment is unavailable or not reliable, the existing phrase-timing method remains the fallback and the result identifies it. The aligner requires the system eSpeak NG and Rubber Band libraries.

Video → Lip Sync uses the separately managed MuseTalk 1.5 CUDA runtime in Settings → Tool catalog → Video. Choose a video, select up to 30 seconds, and choose the replacement audio. The result is exported at 25 fps; audio starts at the beginning of the selection, shorter audio is padded with silence, and longer audio is limited to the selection. See the [approved Lip Sync design](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=988-43799).
