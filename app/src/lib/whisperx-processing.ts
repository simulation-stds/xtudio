export type WhisperxDevice = "cpu" | "cuda";
export type WhisperxStage = "transcription" | "speakers";
export type WhisperxStatus = { installed: boolean; speakerModelReady: boolean; gpuAvailable: boolean };
export type WhisperxGpu = { id: string; name: string; freeMemoryMib: number };
export type WhisperxChoice = { device: WhisperxDevice; label: string; cudaDevice?: string };
export type WhisperxPreference = string[];
export type WhisperxTimings = Record<string, number>;

export function whisperxTimingKey(stage: WhisperxStage, duration: number, gpu?: string) {
  const size = duration <= 45 ? "short" : duration <= 180 ? "medium" : "long";
  return `${stage}:${size}:${gpu ?? "cpu"}`;
}

export function recordWhisperxTime(timings: WhisperxTimings, key: string, elapsed: number, duration: number) {
  const rate = elapsed / duration;
  if (!Number.isFinite(rate) || rate <= 0) return timings;
  const previous = timings[key];
  return { ...timings, [key]: previous > 0 ? previous * 0.65 + rate * 0.35 : rate };
}

const minimumFreeMemoryMiB: Record<WhisperxStage, number> = {
  transcription: 1536,
  speakers: 2048,
};

export function whisperxReady(status: WhisperxStatus, device: WhisperxDevice, stage: WhisperxStage) {
  return status.installed && (device === "cpu" || status.gpuAvailable) &&
    (stage === "transcription" || status.speakerModelReady);
}

export function whisperxChoices(
  stage: WhisperxStage,
  preference: WhisperxPreference,
  status: Record<WhisperxDevice, WhisperxStatus>,
  gpus: WhisperxGpu[],
  automatic?: { duration: number; timings: WhisperxTimings },
): WhisperxChoice[] {
  const available: WhisperxChoice[] = whisperxReady(status.cuda, "cuda", stage)
    ? gpus.filter(gpu => gpu.freeMemoryMib >= minimumFreeMemoryMiB[stage])
      .sort((a, b) => b.freeMemoryMib - a.freeMemoryMib)
      .map(gpu => ({ device: "cuda", label: gpu.name, cudaDevice: gpu.id }))
    : [];
  if (whisperxReady(status.cpu, "cpu", stage)) available.push({ device: "cpu", label: "CPU" });
  if (automatic) {
    const rate = (choice: WhisperxChoice) =>
      automatic.timings[whisperxTimingKey(stage, automatic.duration, choice.cudaDevice)];
    if (available.every(choice => Number.isFinite(rate(choice)) && rate(choice) > 0)) {
      return available.sort((a, b) => rate(a) - rate(b));
    }
    return available;
  }
  const key = (device: WhisperxChoice) => device.cudaDevice ?? "";
  const rank = new Map(preference.map((id, index) => [id, index]));
  return available.sort((a, b) =>
    (rank.get(key(a)) ?? Number.MAX_SAFE_INTEGER) - (rank.get(key(b)) ?? Number.MAX_SAFE_INTEGER));
}

export function isWhisperxDeviceFailure(error: unknown) {
  const message = String(error);
  if (/cancelled|canceled/i.test(message)) return false;
  return /out of memory|cuda (?:error|failed|driver|out of memory|is not available)|no cuda gpus|nvidia gpu unavailable|not enough memory|\b(?:lib)?cublas|\b(?:lib)?cudnn|invalid device ordinal|torch not compiled|could not start transcription tool|set up transcription first|set up speaker detection for the selected processing device|no speakers were detected/i.test(message);
}
