export type WhisperxDevice = "cpu" | "cuda";
export type WhisperxStage = "transcription" | "speakers";
export type WhisperxStatus = { installed: boolean; speakerModelReady: boolean; gpuAvailable: boolean };
export type WhisperxGpu = { id: string; name: string; freeMemoryMib: number };
export type WhisperxChoice = { device: WhisperxDevice; label: string; cudaDevice?: string };
export type WhisperxPreference = { device: WhisperxDevice; cudaDevice?: string };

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
): WhisperxChoice[] {
  const available = whisperxReady(status.cuda, "cuda", stage)
    ? gpus.filter(gpu => gpu.freeMemoryMib >= minimumFreeMemoryMiB[stage])
    : [];
  const gpu = available.find(candidate => candidate.id === preference.cudaDevice)
    ?? available.reduce<WhisperxGpu | undefined>((best, candidate) =>
      !best || candidate.freeMemoryMib > best.freeMemoryMib ? candidate : best, undefined);
  const cpu = whisperxReady(status.cpu, "cpu", stage) ? { device: "cpu", label: "CPU" } as const : undefined;
  const cuda = gpu ? { device: "cuda", label: gpu.name, cudaDevice: gpu.id } as const : undefined;
  return (preference.device === "cpu" ? [cpu, cuda] : [cuda, cpu])
    .filter((choice): choice is NonNullable<typeof choice> => choice !== undefined);
}

export function isWhisperxDeviceFailure(error: unknown) {
  const message = String(error);
  if (/cancelled|canceled/i.test(message)) return false;
  return /out of memory|cuda (?:error|failed|driver|out of memory|is not available)|no cuda gpus|\b(?:lib)?cublas|\b(?:lib)?cudnn|invalid device ordinal|torch not compiled|could not start transcription tool|set up transcription first|set up speaker detection for the selected processing device|no speakers were detected/i.test(message);
}
