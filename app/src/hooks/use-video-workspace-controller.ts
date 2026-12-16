import type { JobTracker, RunningJob } from "@/hooks/use-running-jobs";
import { useEffect } from "react";
import type { useAppSettings } from "@/hooks/use-app-settings";
import type { useToolState } from "@/hooks/use-tool-state";
import { useDerivedUiState } from "@/hooks/use-derived-ui-state";
import { useFilePickers } from "@/hooks/use-file-pickers";
import { useModelCompare } from "@/hooks/use-model-compare";
import { useVideoForm } from "@/hooks/use-video-form";
import { getVideoSelectionMetrics, useVideoInteractionState } from "@/hooks/use-video-interaction-state";
import { useVideoJobs } from "@/hooks/use-video-jobs";
import { useVideoMedia } from "@/hooks/use-video-media";
import { useVideoPlayback } from "@/hooks/use-video-playback";
import { useVideoTimeline } from "@/hooks/use-video-timeline";
import { backendDevice, cudaPreference, defaultModelDevice, processingDeviceOrder, processingDevices,
  resolveModelDevice, vulkanPreference } from "@/lib/model-devices";

type UseVideoWorkspaceControllerArgs = {
  appendLog: (message: string) => void;
  resetJobProgress: () => void;
  jobs: JobTracker;
  activeJobs: RunningJob[];
  visible: boolean;
  appSettingsState: ReturnType<typeof useAppSettings>;
  toolState: ReturnType<typeof useToolState>;
};

export function useVideoWorkspaceController({
  appendLog,
  resetJobProgress,
  jobs,
  activeJobs,
  visible,
  appSettingsState,
  toolState,
}: UseVideoWorkspaceControllerArgs) {
  const videoInteraction = useVideoInteractionState();
  const { models, rifeModels } = toolState;
  const { savedAppSettings: appSettings } = appSettingsState;
  const videoMedia = useVideoMedia({
    videoRef: videoInteraction.videoRef,
    previewCanPlayLoggedRef: videoInteraction.previewCanPlayLoggedRef,
    appendLog,
    resetJobProgress,
    setTimelineHoverTime: videoInteraction.setTimelineHoverTime,
    setIsVideoPlaying: videoInteraction.setIsVideoPlaying,
    setTrimStart: videoInteraction.setTrimStart,
    setTrimEnd: videoInteraction.setTrimEnd,
  });
  const videoForm = useVideoForm({
    inputPath: videoMedia.inputPath,
    models,
    rifeModels,
  });
  const filePickers = useFilePickers({
    setAppSettings: appSettingsState.setAppSettings,
    appendLog,
  });

  useEffect(() => {
    const selection = appSettings.processingDevicePriority.length ? "favorite" : defaultModelDevice(appSettings.preferredModelDevice);
    videoForm.setSelectedDevice(selection);
    videoForm.setSelectedCudaDevice(selection);
  }, [appSettings.preferredModelDevice, appSettings.processingDevicePriority, videoForm.setSelectedDevice, videoForm.setSelectedCudaDevice]);

  const videoMetrics = getVideoSelectionMetrics(
    videoMedia.metadata,
    videoInteraction.trimStart,
    videoInteraction.trimEnd,
    videoInteraction.playSelectionOnly,
  );
  const videoTimeline = useVideoTimeline({
    duration: videoMetrics.duration,
    previewStart: videoMedia.previewStart,
    previewEnd: videoMedia.previewEnd,
    trimStart: videoInteraction.trimStart,
    trimEnd: videoInteraction.trimEnd,
    currentTime: videoMedia.currentTime,
    timelineHoverTime: videoInteraction.timelineHoverTime,
    timelineRef: videoInteraction.timelineRef,
    thumbnailGridRef: videoInteraction.thumbnailGridRef,
  });
  const videoPlayback = useVideoPlayback({
    videoRef: videoInteraction.videoRef,
    selectionSeekInProgressRef: videoInteraction.selectionSeekInProgressRef,
    duration: videoMetrics.duration,
    shouldPlaySelection: videoMetrics.shouldPlaySelection,
    loopPlayback: videoInteraction.loopPlayback,
    trimStart: videoInteraction.trimStart,
    trimEnd: videoInteraction.trimEnd,
    previewStart: videoMedia.previewStart,
    previewEnd: videoMedia.previewEnd,
    timelineTimeFromClientX: videoTimeline.timelineTimeFromClientX,
    setCurrentTime: videoMedia.setCurrentTime,
    setIsVideoMuted: videoInteraction.setIsVideoMuted,
    setTimelineHoverTime: videoInteraction.setTimelineHoverTime,
    setIsVideoPlaying: videoInteraction.setIsVideoPlaying,
    setTrimStart: videoInteraction.setTrimStart,
    setTrimEnd: videoInteraction.setTrimEnd,
    setPreviewStart: videoMedia.setPreviewStart,
    setPreviewEnd: videoMedia.setPreviewEnd,
    appendLog,
  });
  const devices = processingDevices(toolState.devices, toolState.cudaDevices, toolState.cpuName);
  const order = processingDeviceOrder(appSettings, devices);
  const ranked = appSettings.processingDevicePriority.length > 0;
  const vulkanDevice = ranked
    ? backendDevice(order, devices, "vulkan", videoForm.action === "rife_interpolate")
    : vulkanPreference(appSettings.preferredModelDevice, toolState.devices, toolState.cudaDevices);
  const cudaDevice = ranked ? backendDevice(order, devices, "cuda")
    : cudaPreference(appSettings.preferredModelDevice, toolState.devices, toolState.cudaDevices);
  const videoJobs = useVideoJobs({
    metadata: videoMedia.metadata,
    inputPath: videoMedia.inputPath,
    currentTime: videoMedia.currentTime,
    videoForm,
    videoInteraction,
    preferredModelDevice: vulkanDevice,
    preferredCudaDevice: cudaDevice,
    devices: toolState.devices,
    faceFusionSourcePath: filePickers.faceFusionSourcePath,
    lipSyncAudioPath: filePickers.lipSyncAudioPath,
    wan22ReferencePath: filePickers.wan22ReferencePath,
    onVideoOutput: videoMedia.loadVideo,
    appendLog,
    jobs,
    activeJobs,
    visible,
  });
  const modelCompare = useModelCompare({
    metadata: videoMedia.metadata,
    inputPath: videoMedia.inputPath,
    currentTime: videoMedia.currentTime,
    selectedDevice: videoForm.selectedDevice,
    preferredModelDevice: vulkanDevice,
    tileSize: videoForm.tileSize,
    flashDevice: resolveModelDevice(videoForm.selectedCudaDevice, cudaDevice),
    threads: videoForm.threads,
    appendLog,
    jobs,
    activeJobs,
  });
  const derivedState = useDerivedUiState({
    selectedModel: videoForm.selectedModel,
    selectedFrames: videoMetrics.selectedFrames,
    rifeMultiplier: videoForm.rifeMultiplier,
    models,
    rifeModels,
    preferredCudaDevice: cudaDevice,
    faceFusionStatus: toolState.faceFusionStatus,
    faceFusionProvider: videoForm.faceFusionProvider,
    setFaceFusionProvider: videoForm.setFaceFusionProvider,
    tools: toolState.tools,
    toolStorage: toolState.toolStorage,
  });

  return {
    videoInteraction,
    videoMetrics,
    videoMedia,
    videoForm,
    filePickers,
    videoTimeline,
    videoPlayback,
    videoJobs,
    modelCompare,
    preferredVulkanDevice: vulkanDevice,
    derivedState,
  };
}
