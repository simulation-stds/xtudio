import { invoke } from "@tauri-apps/api/core";
import { whisperxReady, type WhisperxDevice, type WhisperxGpu, type WhisperxStatus } from "./whisperx-processing";

type SpeakerStatus = WhisperxStatus & { speakerModelCached: boolean; tokenConfigured: boolean };
type Installed = { installed: boolean };
type SetupStep = { label: string; estimateMb: number; command: string; args: Record<string, unknown> };

export type DubSetupPlan = {
  steps: SetupStep[];
  requirements: string[];
  credentialRequired: boolean;
  status?: Record<WhisperxDevice, SpeakerStatus>;
  translationDevice?: string;
};

export const dubEngineRuntime = {
  omni_voice: { model: "omnivoice_q8", label: "OmniVoice Q8", estimateMb: 1200 },
  moss_cosy_voice: { model: "dub_hybrid", label: "MOSS / CosyVoice", estimateMb: 11690 },
} as const;

export async function inspectDubSetup(engine: "qwen" | keyof typeof dubEngineRuntime, preferred: WhisperxDevice, forceCpu: boolean, detectSpeakers: boolean): Promise<DubSetupPlan> {
  const plan: DubSetupPlan = { steps: [], requirements: [], credentialRequired: false };
  if (!/Linux/i.test(navigator.userAgent)) {
    plan.requirements.push("Translate audio currently requires the Linux audio runtimes.");
    return plan;
  }
  const gpus = await invoke<WhisperxGpu[]>("whisperx_cuda_devices");
  if (!gpus.length) {
    plan.requirements.push("Dub generation needs an NVIDIA GPU with a working CUDA driver. This machine can still use the standalone transcription tool.");
    return plan;
  }
  const system = await Promise.all(["ffmpeg", "ffprobe"].map(tool => invoke<{ path: string | null }>("probe_tool", { tool })));
  if (system.some(tool => !tool.path)) {
    plan.requirements.push("Install FFmpeg from the Core catalog or your system package manager, then check setup again.");
    return plan;
  }
  const speechRuntime = engine === "qwen" ? undefined : dubEngineRuntime[engine];
  const [cpu, cuda, bandit, cleanup, tts, credential, speech] = await Promise.all([
    invoke<SpeakerStatus>("transcription_status", { device: "cpu" }),
    invoke<SpeakerStatus>("transcription_status", { device: "cuda" }),
    invoke<Installed>("audio_model_status", { model: "bandit" }),
    invoke<Installed>("audio_model_status", { model: "deepfilter" }),
    invoke<Installed>("audio_generation_status", { model: "qwen_06" }),
    invoke<{ configured: boolean }>("deepseek_key_status"),
    speechRuntime ? invoke<Installed>("audio_generation_status", { model: speechRuntime.model }) : undefined,
  ]);
  const models = { cpu, cuda };
  plan.status = models;
  plan.translationDevice = credential.configured ? "DeepSeek" : gpus[0].name;
  const localTranslation = credential.configured ? undefined :
    await invoke<Installed>("audio_generation_status", { model: "translation_qwen_4b" });
  const alternate = preferred === "cuda" ? "cpu" : "cuda";
  const device = forceCpu ? "cpu" :
    !whisperxReady(models[preferred], preferred, "transcription") && whisperxReady(models[alternate], alternate, "transcription")
      ? alternate : preferred;
  const label = device === "cuda" ? "NVIDIA GPU" : "CPU";
  if (!whisperxReady(models[device], device, "transcription")) {
    plan.steps.push({ label: `WhisperX · ${label}`, estimateMb: device === "cuda" ? 4700 : 1600,
      command: "setup_transcription", args: { device, model: "small", language: "en" } });
  }
  const speakerReady = forceCpu ? cpu.speakerModelReady :
    whisperxReady(cpu, "cpu", "speakers") || whisperxReady(cuda, "cuda", "speakers");
  if (detectSpeakers && !speakerReady) {
    const speaker = models[device];
    plan.credentialRequired = !speaker.speakerModelCached && !speaker.tokenConfigured;
    plan.steps.push({ label: `Speaker detection · ${label}`, estimateMb: speaker.speakerModelCached ? 0 : 50,
      command: "setup_speaker_detection", args: { device } });
  }
  if (!bandit.installed) plan.steps.push({ label: `Bandit v2 · ${label}`,
    estimateMb: device === "cuda" ? 4400 : 1100, command: "manage_audio_model", args: { model: "bandit", uninstall: false, banditDevice: device } });
  if (!cleanup.installed) plan.steps.push({ label: "DeepFilterNet · CPU",
    estimateMb: 15, command: "manage_audio_model", args: { model: "deepfilter", uninstall: false } });
  for (const [model, status, title, estimateMb] of [
    ["translation_qwen_4b", localTranslation, "Qwen 4B · Local translation", 3400],
    ["qwen_06", tts, "Qwen3-TTS · Preset voices", 5700],
  ] as const) {
    if (status && !status.installed) plan.steps.push({ label: title, estimateMb, command: "manage_audio_generation", args: { model, uninstall: false } });
  }
  if (speechRuntime && !speech?.installed) {
    const { model, label, estimateMb } = speechRuntime;
    plan.steps.push({ label, estimateMb, command: "manage_audio_generation", args: { model, uninstall: false } });
  }
  return plan;
}
