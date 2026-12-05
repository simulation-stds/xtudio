import type { JobTracker, RunningJob } from "@/hooks/use-running-jobs";
import { useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { fileName, formatTime } from "@/lib/media-utils";
import { resolveModelDevice } from "@/lib/model-devices";

type ModelPreview = {
  model: string;
  scale: string;
  dataUrl?: string;
  data_url?: string;
};

type ModelCompareOriginal = {
  dataUrl: string;
  totalWork: number;
};

type ModelCompareResult = {
  previews: ModelPreview[];
  unavailable?: { model: string; reason: string }[];
};

type UseModelCompareArgs = {
  metadata: unknown | null;
  inputPath: string;
  currentTime: number;
  selectedDevice: string;
  preferredModelDevice: string;
  tileSize: string;
  flashDevice: string;
  threads: string;
  appendLog: (message: string) => void;
  jobs: JobTracker;
  activeJobs: RunningJob[];
};

export function useModelCompare({
  metadata,
  inputPath,
  currentTime,
  selectedDevice,
  preferredModelDevice,
  tileSize,
  flashDevice,
  threads,
  appendLog,
  jobs,
  activeJobs,
}: UseModelCompareArgs) {
  const [isCompareOpen, setIsCompareOpen] = useState(false);
  const [isComparingModels, setIsComparingModels] = useState(false);
  const [compareError, setCompareError] = useState("");
  const [modelPreviews, setModelPreviews] = useState<ModelPreview[]>([]);
  const [original, setOriginal] = useState<ModelCompareOriginal | null>(null);
  const [comparisonStartedAt, setComparisonStartedAt] = useState(0);
  const [compareInputPath, setCompareInputPath] = useState("");
  const [unavailable, setUnavailable] = useState<NonNullable<ModelCompareResult["unavailable"]>>([]);
  const [includesFlash, setIncludesFlash] = useState(false);
  const [selectedCompareModel, setSelectedCompareModel] = useState("");
  const [compareFrameTime, setCompareFrameTime] = useState(0);
  const [comparisonRun, setComparisonRun] = useState(0);

  const selectedComparePreview = modelPreviews.find((item) => item.model === selectedCompareModel) || modelPreviews[0];
  const currentInputKey = inputPath.trim();
  const hasCurrentVideoComparison = Boolean(original?.dataUrl && modelPreviews.length && compareInputPath === currentInputKey);

  async function compare(includeFlash: boolean) {
    if (!metadata) {
      appendLog("Load a video before testing models.");
      return;
    }

    setIsCompareOpen(true);
    if (isComparingModels) {
      appendLog("Model comparison is already running.");
      return;
    }

    const id = jobs.begin({ category: "video", action: "compare-models", source: inputPath,
      sourceLabel: fileName(inputPath), label: "Compare upscale models" });
    if (!id) return;
    setIsComparingModels(true);
    setCompareError("");
    setModelPreviews([]);
    setUnavailable([]);
    setIncludesFlash(includeFlash);
    setOriginal(null);
    setComparisonStartedAt(performance.now());
    setCompareInputPath(inputPath.trim());
    setSelectedCompareModel("");
    setCompareFrameTime(currentTime);
    setComparisonRun(run => run + 1);
    appendLog(`Comparing upscale models at ${formatTime(currentTime)}...`);
    try {
      const onOriginal = new Channel<ModelCompareOriginal>();
      onOriginal.onmessage = setOriginal;
      const result = await invoke<ModelCompareResult>("compare_realesrgan_models", {
        jobId: id,
        onOriginal,
        path: inputPath.trim(),
        currentTime,
        device: resolveModelDevice(selectedDevice, preferredModelDevice),
        tileSize,
        threads,
        includeFlash,
        flashDevice,
      });
      setCompareInputPath(inputPath.trim());
      setModelPreviews(result.previews);
      setUnavailable(result.unavailable ?? []);
      setSelectedCompareModel(result.previews[0]?.model || "");
      appendLog(`Generated ${result.previews.length} model previews.`);
    } catch (error) {
      const message = String(error).trim();
      setCompareError(message);
      appendLog(`Model test failed: ${message}`);
    } finally {
      jobs.finish(id);
      setIsComparingModels(false);
    }
  }

  function viewLastComparison() {
    if (!hasCurrentVideoComparison) {
      appendLog("No comparison cached for the current video yet.");
      return;
    }
    setIsCompareOpen(true);
  }

  const activity = activeJobs.find(job => job.category === "video" && job.action === "compare-models");
  return {
    activity,
    cancel: () => activity ? jobs.cancel(activity.id) : Promise.resolve(),
    isCompareOpen,
    isComparingModels,
    compareError,
    modelPreviews,
    compareOriginal: original?.dataUrl ?? "",
    comparisonWork: original?.totalWork ?? 0,
    comparisonStartedAt,
    compareFrameTime,
    comparisonRun,
    selectedCompareModel,
    selectedComparePreview,
    hasCurrentVideoComparison,
    setIsCompareOpen,
    setSelectedCompareModel,
    unavailable,
    includesFlash,
    compareModels: () => compare(false),
    compareAllModels: () => compare(true),
    retryComparison: () => compare(includesFlash),
    viewLastComparison,
  };
}
