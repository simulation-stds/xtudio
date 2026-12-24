import type { AppendLog } from "@/lib/job-log";
import { flashVsrOutputSize } from "@/lib/flashvsr";
import { useCallback, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { jobKey, type JobTracker, type RunningJob } from "@/hooks/use-running-jobs";
import { workspaceTool } from "@/lib/workspace-tools";
import { fileName } from "@/lib/media-utils";
import type { RealEsrganDevice } from "@/hooks/use-tool-state";
import type { useVideoForm } from "@/hooks/use-video-form";
import type { useVideoInteractionState } from "@/hooks/use-video-interaction-state";
import { recordVideoEtaRuntime, type VideoEtaInput } from "@/lib/eta";
import { resolveModelDevice } from "@/lib/model-devices";
import { exportContactSheet } from "@/lib/contact-sheet";
import { contactSheetAspect } from "@/lib/contact-sheet-layout";
import type { VideoMetadata } from "@/hooks/use-video-media";

type JobResult = {
  outputPath: string;
  log: string;
};

type VideoJobStatus = { action: string; inputPath: string } & (
  | ({ kind: "running" } & RunningJob)
  | { kind: "saved"; outputPath: string; sourceStart: number; sourceEnd: number; sourceFps: number }
  | { kind: "failed"; error: string }
  | { kind: "cancelled" }
);

type UseVideoJobsArgs = {
  metadata: VideoMetadata | null;
  inputPath: string;
  currentTime: number;
  videoForm: ReturnType<typeof useVideoForm>;
  videoInteraction: ReturnType<typeof useVideoInteractionState>;
  preferredModelDevice: string;
  preferredCudaDevice: string;
  devices: RealEsrganDevice[];
  faceFusionSourcePath: string;
  lipSyncAudioPath: string;
  wan22ReferencePath: string;
  onVideoOutput: (path: string) => Promise<void>;
  appendLog: AppendLog;
  jobs: JobTracker;
  activeJobs: RunningJob[];
  visible: boolean;
};

function lastLogLines(log: string) {
  return log.trim().split(/\r?\n/).slice(-8).join("\n");
}

export function useVideoJobs({
  metadata,
  inputPath,
  currentTime,
  videoForm,
  videoInteraction,
  preferredModelDevice,
  preferredCudaDevice,
  devices,
  faceFusionSourcePath,
  lipSyncAudioPath,
  wan22ReferencePath,
  onVideoOutput,
  appendLog,
  jobs,
  activeJobs,
  visible,
}: UseVideoJobsArgs) {
  const [results, setResults] = useState<Record<string, VideoJobStatus>>({});
  const [generations, setGenerations] = useState<Record<string, { path: string; action: string; prompt: string; references: string[] }>>({});
  const latest = useRef({ action: videoForm.action, inputPath, visible });
  latest.current = { action: videoForm.action, inputPath, visible };
  const action = videoForm.action;
  const generating = action === "wan21_generate" || action === "wan22_generate";
  const source = action === "wan22_generate" ? wan22ReferencePath : generating ? "" : inputPath;
  const currentKey = jobKey("video", action, source);
  const running = activeJobs.find(job => job.category === "video" && job.action === action && job.source === source);

  const runJob = useCallback(async () => {
    const isWan21 = videoForm.action === "wan21_generate";
    const isWan22 = videoForm.action === "wan22_generate";
    const isGenerativeVideo = isWan21 || isWan22;
    if (action === "choose_upscale") return;
    const flashSize = action === "flashvsr_upscale"
      ? flashVsrOutputSize(metadata, videoForm.flashScale, videoForm.flashWidth, videoForm.flashHeight) : null;
    if (action === "flashvsr_upscale" && !flashSize) {
      appendLog("Choose a valid FlashVSR output size.");
      return;
    }
    if (!metadata && !isGenerativeVideo) {
      appendLog("Load a video before running a job.");
      return;
    }
    if (isWan21 && !videoForm.wan21Prompt.trim()) {
      appendLog("Wan2.1 needs a prompt.");
      return;
    }
    if (isWan22 && !videoForm.wan22Prompt.trim()) {
      appendLog("Wan2.2 needs a prompt.");
      return;
    }

    const label = isWan22 ? "WAN 2.2" : isWan21 ? "WAN 2.1" : workspaceTool("video", action)?.label ?? action;
    const localCancel = action === "contact_sheet" ? new AbortController() : null;
    let id: string | null = null;
    id = jobs.begin({
      category: "video", action, source, label, sourceLabel: fileName(source) || "Text prompt",
    }, localCancel ? async () => {
      localCancel.abort();
      await invoke("cancel_job", { jobId: id });
      return true;
    } : undefined);
    if (!id) return;
    const jobSource = { action, inputPath };
    const saveStatus = (status: VideoJobStatus) => setResults(previous => ({ ...previous, [currentKey]: status }));
    const logContext = { operationId: id, source: label };
    appendLog(fileName(source) || "Text prompt", { ...logContext, kind: "run" });
    const startedAt = performance.now();
    const etaInput = buildVideoEtaInput({
      metadata,
      videoForm,
      videoInteraction,
      preferredModelDevice,
      devices,
    });
    try {
      const effectiveSocialFps = videoForm.socialFps === "auto" ? String(metadata?.fps || 24) : videoForm.socialFps;
      const request = (command: string, args: Record<string, unknown>) => invoke<JobResult>(command, { ...args, jobId: id });
      const effectiveDevice = isGenerativeVideo || action === "flashvsr_upscale"
        ? resolveModelDevice(videoForm.selectedCudaDevice, preferredCudaDevice)
        : resolveModelDevice(videoForm.selectedDevice, preferredModelDevice);
      const result =
        videoForm.action === "contact_sheet"
          ? await exportContactSheet({
              path: inputPath.trim(),
              start: videoInteraction.trimStart,
              end: videoInteraction.trimEnd,
              count: Number(videoForm.contactSheetFrameCount),
              tileWidth: Number(videoForm.contactSheetResolution),
              portraitAspect: contactSheetAspect(metadata, videoForm.contactSheetLayout),
              outputName: videoForm.outputName,
            }, localCancel?.signal, id)
          : videoForm.action === "wan21_generate"
          ? await request("run_wan21_video_job", {
              options: {
                prompt: videoForm.wan21Prompt,
                outputName: videoForm.outputName,
                orientation: videoForm.wan21Orientation,
                size: videoForm.wan21Size,
                frameCount: Number(videoForm.wan21FrameCount),
                steps: Number(videoForm.wan21Steps),
                guidance: Number(videoForm.wan21Guidance),
                seed: videoForm.wan21Seed,
                device: effectiveDevice,
                offloadModel: videoForm.wan21OffloadModel,
                t5Cpu: videoForm.wan21T5Cpu,
              },
            })
          : videoForm.action === "wan22_generate"
          ? await request("run_wan22_video_job", {
              options: {
                prompt: videoForm.wan22Prompt,
                imagePath: wan22ReferencePath.trim() || null,
                outputName: videoForm.outputName,
                orientation: videoForm.wan22Orientation,
                size: videoForm.wan22Size,
                frameCount: Number(videoForm.wan22FrameCount),
                steps: Number(videoForm.wan22Steps),
                guidance: Number(videoForm.wan22Guidance),
                seed: videoForm.wan22Seed,
                device: effectiveDevice,
                offloadModel: videoForm.wan22OffloadModel,
                convertModelDtype: videoForm.wan22ConvertModelDtype,
                t5Cpu: videoForm.wan22T5Cpu,
              },
            })
          : flashSize
          ? await request("run_flashvsr_job", {
              options: {
                inputPath: inputPath.trim(), outputName: videoForm.outputName,
                ...flashSize, device: effectiveDevice, decoding: videoForm.flashDecode,
                trimStart: videoInteraction.trimStart, trimEnd: videoInteraction.trimEnd,
              },
            })
          : videoForm.action === "realesrgan_upscale"
          ? await request("run_upscale_job", {
              options: {
                inputPath: inputPath.trim(),
                outputName: videoForm.outputName,
                model: videoForm.selectedModel,
                device: effectiveDevice,
                fps: metadata?.fps || 24,
                crf: videoForm.crf,
                encoderPreset: videoForm.encoderPreset,
                tileSize: videoForm.tileSize,
                threads: videoForm.threads,
                trimStart: videoInteraction.trimStart,
                trimEnd: videoInteraction.trimEnd,
              },
            })
          : videoForm.action === "social_export"
            ? await request("run_social_export_job", {
                options: {
                  inputPath: inputPath.trim(),
                  outputName: videoForm.outputName,
                  format: videoForm.socialFormat,
                  trimStart: videoInteraction.trimStart,
                  trimEnd: videoInteraction.trimEnd,
                  fps: effectiveSocialFps,
                  width: videoForm.socialWidth,
                  loopOutput: videoForm.socialLoop,
                  scaleFilter: videoForm.socialScaleFilter,
                  crf: videoForm.socialCrf,
                  quality: videoForm.socialQuality,
                  preset: videoForm.socialPreset,
                  includeAudio: videoForm.socialIncludeAudio,
                },
              })
            : videoForm.action === "rife_interpolate"
              ? await request("run_rife_job", {
                  options: {
                    inputPath: inputPath.trim(),
                    outputName: videoForm.outputName,
                    model: videoForm.selectedRifeModel,
                    device: effectiveDevice,
                    multiplier: Number(videoForm.rifeMultiplier),
                    fps: metadata?.fps || 24,
                    crf: videoForm.crf,
                    encoderPreset: videoForm.encoderPreset,
                    threads: videoForm.threads,
                    ttaSpatial: videoForm.rifeTtaSpatial,
                    ttaTemporal: videoForm.rifeTtaTemporal,
                    uhd: videoForm.rifeUhd,
                    trimStart: videoInteraction.trimStart,
                    trimEnd: videoInteraction.trimEnd,
                  },
                })
              : videoForm.action === "lipsync"
                ? await request("run_musetalk_job", { options: { inputPath: inputPath.trim(), audioPath: lipSyncAudioPath.trim(), outputName: videoForm.outputName, trimStart: videoInteraction.trimStart, trimEnd: videoInteraction.trimEnd } })
              : videoForm.action === "facefusion"
                ? await request("run_facefusion_job", {
                    options: {
                      inputPath: inputPath.trim(),
                      sourcePath: faceFusionSourcePath.trim(),
                      outputName: videoForm.outputName,
                      processorPreset: videoForm.faceFusionProcessor,
                      executionProvider: videoForm.faceFusionProvider,
                      trimStart: videoInteraction.trimStart,
                      trimEnd: videoInteraction.trimEnd,
                    },
                  })
                : await request("run_ffmpeg_job", {
                      options: {
                        inputPath: inputPath.trim(),
                        outputName: videoForm.outputName,
                        action: videoForm.action,
                        trimStart: videoInteraction.trimStart,
                        trimEnd: videoInteraction.trimEnd,
                        currentTime,
                        audioFormat: videoForm.audioFormat,
                      },
                    });
      if (result.log.trim() && videoForm.action !== "realesrgan_upscale") {
        appendLog(lastLogLines(result.log), { ...logContext, kind: "detail" });
      }
      recordVideoEtaRuntime(etaInput, performance.now() - startedAt);
      appendLog(`${fileName(result.outputPath)}\n${result.outputPath}`, { ...logContext, kind: "saved", notify: "success" });
      saveStatus({ ...jobSource, kind: "saved", outputPath: result.outputPath,
        sourceStart: videoInteraction.trimStart, sourceEnd: videoInteraction.trimEnd, sourceFps: metadata?.fps ?? 0 });
      if (isGenerativeVideo) {
        const generation = { path: result.outputPath, action,
          prompt: isWan22 ? videoForm.wan22Prompt : videoForm.wan21Prompt,
          references: isWan22 && wan22ReferencePath ? [wan22ReferencePath] : [] };
        setGenerations(previous => ({ ...previous, [action]: generation }));
        if (latest.current.visible && latest.current.action === action && latest.current.inputPath === inputPath) {
          await onVideoOutput(result.outputPath);
        }
      }
    } catch (error) {
      const message = String(error).trim();
      if (localCancel?.signal.aborted || /\bcancell?ed\b/i.test(message)) {
        saveStatus({ ...jobSource, kind: "cancelled" });
        appendLog("Cancelled", { ...logContext, kind: "cancelled" });
      } else {
        saveStatus({ ...jobSource, kind: "failed", error: message });
        appendLog(message, { ...logContext, kind: "error", notify: "failure" });
      }
    } finally {
      jobs.finish(id);
    }
  }, [
    appendLog,
    currentTime,
    faceFusionSourcePath, lipSyncAudioPath,
    wan22ReferencePath,
    onVideoOutput,
    inputPath,
    metadata,
    preferredModelDevice,
    preferredCudaDevice,
    devices,
    videoForm,
    videoInteraction,
    action,
    currentKey,
    jobs,
    source,
  ]);

  const savedOutput = Object.values(results).find(status => status.action === action &&
    status.kind === "saved" && status.outputPath === inputPath);
  const currentJob = running ? { ...running, inputPath: running.source, kind: "running" as const }
    : results[currentKey] ?? savedOutput ?? null;
  const cancel = () => running ? jobs.cancel(running.id) : Promise.resolve();
  return { runJob, cancel, currentJob, generatedVideo: generations[action] ?? null, isRunning: Boolean(running) };
}

function buildVideoEtaInput({
  metadata,
  videoForm,
  videoInteraction,
  preferredModelDevice,
  devices,
}: {
  metadata: VideoMetadata | null;
  videoForm: ReturnType<typeof useVideoForm>;
  videoInteraction: ReturnType<typeof useVideoInteractionState>;
  preferredModelDevice: string;
  devices: RealEsrganDevice[];
}): VideoEtaInput {
  return {
    action: videoForm.action,
    metadata,
    selectedDuration: Math.max(0, videoInteraction.trimEnd - videoInteraction.trimStart),
    selectedModel: videoForm.selectedModel,
    selectedRifeModel: videoForm.selectedRifeModel,
    selectedDevice: videoForm.selectedDevice,
    tileSize: videoForm.tileSize,
    threads: videoForm.threads,
    preferredModelDevice,
    devices,
    rifeMultiplier: videoForm.rifeMultiplier,
    rifeTtaSpatial: videoForm.rifeTtaSpatial,
    rifeTtaTemporal: videoForm.rifeTtaTemporal,
    rifeUhd: videoForm.rifeUhd,
    faceFusionProcessor: videoForm.faceFusionProcessor,
    faceFusionProvider: videoForm.faceFusionProvider,
  };
}
