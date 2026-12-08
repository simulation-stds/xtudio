import { invoke } from "@tauri-apps/api/core";
import { WorkspaceInspector } from "@/components/workspace-inspector";
import { SidebarAlert } from "@/components/sidebar-alert";
import { workspaceTool } from "@/lib/workspace-tools";
import { VideoEffectsControls, VideoEffectsExport } from "./video-effects-controls";
import type { Transcription } from "@/hooks/use-transcription";
import { SubtitleOptions, SubtitleSettingsActions, TranscriptionTools } from "@/components/transcription-tools";
import { UpscaleChooser, type UpscaleEngine } from "@/components/sidebars/video-actions/upscale-chooser";
import { FlashVsrSettings } from "@/components/sidebars/video-actions/flashvsr-settings";
import { cudaPreference } from "@/lib/model-devices";
import { flashVsrOutputSize } from "@/lib/flashvsr";
import { useEffect, useId, useState, type ReactNode } from "react";
import { PrimaryButton, SecondaryButton } from "@/components/app-controls";
import { VideoActionSettings } from "@/components/sidebars/video-action-settings";
import { VideoTrimSettings } from "@/components/sidebars/video-trim-settings";
import { VideoJobAlert } from "@/components/sidebars/video-job-alert";
import { Button } from "@/components/ui/button";
import type { useDerivedUiState } from "@/hooks/use-derived-ui-state";
import type { useFilePickers } from "@/hooks/use-file-pickers";
import type { useModelCompare } from "@/hooks/use-model-compare";
import type { useToolState } from "@/hooks/use-tool-state";
import type { useVideoForm } from "@/hooks/use-video-form";
import type { getVideoSelectionMetrics, useVideoInteractionState } from "@/hooks/use-video-interaction-state";
import type { useVideoJobs } from "@/hooks/use-video-jobs";
import type { useVideoMedia } from "@/hooks/use-video-media";
import { validContactSheetFrameCount } from "@/lib/contact-sheet";
import { fileName, formatTimecode, localAssetSrc, outputExtension, socialExtension } from "@/lib/media-utils";

type VideoSidebarProps = {
  transcription: Transcription;
  videoInteraction: ReturnType<typeof useVideoInteractionState>;
  videoMetrics: ReturnType<typeof getVideoSelectionMetrics>;
  videoMedia: ReturnType<typeof useVideoMedia>;
  videoForm: ReturnType<typeof useVideoForm>;
  videoJobs: ReturnType<typeof useVideoJobs>;
  toolState: ReturnType<typeof useToolState>;
  filePickers: ReturnType<typeof useFilePickers>;
  modelCompare: ReturnType<typeof useModelCompare>;
  derivedState: ReturnType<typeof useDerivedUiState>;
  preferredModelDevice: string;
  onTrimStart: (seconds: number) => void;
  onTrimEnd: (seconds: number) => void;
  onOpenUpscaleSetup: (engine?: UpscaleEngine) => void;
  onOpenMuseTalkSetup: () => void;
  onOpenFonts: () => void;
  generationStatus: ReactNode;
  generationResult: ReactNode;
  reviewingResult: boolean;
  resultReviewActions: ReactNode;
  reviewControls: ReactNode;
  jobProgress: number;
  jobStep: string;
};

export function VideoSidebar({
  transcription,
  videoInteraction,
  videoMetrics,
  videoMedia,
  videoForm,
  videoJobs,
  toolState,
  filePickers,
  modelCompare,
  derivedState,
  preferredModelDevice,
  onTrimStart,
  onTrimEnd,
  onOpenUpscaleSetup,
  onOpenMuseTalkSetup,
  onOpenFonts,
  generationStatus,
  generationResult,
  reviewingResult,
  resultReviewActions,
  reviewControls,
  jobProgress,
  jobStep,
}: VideoSidebarProps) {
  useEffect(() => { transcription.videoEffects.update({enabled:videoForm.action === "video_effects"}); }, [videoForm.action,videoMedia.inputPath]);
  const [museReady, setMuseReady] = useState<boolean | null>(null);
  useEffect(() => {
    if (videoForm.action !== "lipsync") return;
    const refresh = () => { void invoke<{ installed: boolean }>("musetalk_status").then(s => setMuseReady(s.installed)).catch(() => setMuseReady(false)); };
    refresh(); window.addEventListener("musetalk-status-changed", refresh);
    return () => window.removeEventListener("musetalk-status-changed", refresh);
  }, [videoForm.action]);
  const faceFusionSourceSrc = localAssetSrc(filePickers.faceFusionSourcePath);
  const faceFusionSourceName = fileName(filePickers.faceFusionSourcePath);
  const selectedFramesLabel = videoMetrics.selectedFrames ? `${videoMetrics.selectedFrames.toLocaleString()} frames` : "No frames yet";
  const isTrim = videoForm.action === "trim_mp4";
  const isCaptionTool = videoForm.action === "transcribe";
  const captionSettings = isCaptionTool && Boolean(transcription.project && transcription.duration);
  const groupingFormId = useId();
  const hasSetup = !isTrim && !["extract_frame", "video_effects"].includes(videoForm.action);
  const isWan21 = videoForm.action === "wan21_generate";
  const isWan22 = videoForm.action === "wan22_generate";
  const isGenerativeVideo = isWan21 || isWan22;
  const isChooser = videoForm.action === "choose_upscale";
  const isFlash = videoForm.action === "flashvsr_upscale";
  const isUpscale = videoForm.action === "realesrgan_upscale";
  const installed = {
    realesrgan: Boolean(toolState.tools?.realesrgan && toolState.models.length),
    flashvsr: Boolean(toolState.tools?.flashvsr),
  };
  const upscaleChecksPending = ["realesrgan", "flashvsr", "devices", "cudaDevices"].some(tool => {
    const state = toolState.checks[tool];
    return !state || state === "checking";
  });
  const missingFlash = isFlash && !installed.flashvsr;
  const invalidFlashOutput = isFlash && !flashVsrOutputSize(videoMedia.metadata, videoForm.flashScale, videoForm.flashWidth, videoForm.flashHeight);
  const missingUpscaleModel = isUpscale && (!toolState.tools?.realesrgan || !toolState.models.some(model => model.name === videoForm.selectedModel));
  const isRife = videoForm.action === "rife_interpolate";
  const missingRifeModel = isRife && (!toolState.tools?.rife || !toolState.rifeModels.some(model => model.name === videoForm.selectedRifeModel));
  const needsUpscaleSetup = (missingUpscaleModel && toolState.checks.realesrgan === "checked" ||
    missingRifeModel && toolState.checks.rife === "checked") && !!videoMedia.metadata;
  const setupModel = isRife ? videoForm.selectedRifeModel : videoForm.selectedModel;
  const runDisabled = videoJobs.isRunning
    || (!isGenerativeVideo && (!videoMedia.metadata || videoMedia.isLoading))
    || (isTrim && videoMetrics.selectedDuration <= 0)
    || (videoForm.action === "contact_sheet" && (
      !validContactSheetFrameCount(Number(videoForm.contactSheetFrameCount))
      || videoInteraction.trimEnd <= videoInteraction.trimStart
    ))
    || missingUpscaleModel
    || missingFlash
    || invalidFlashOutput
    || missingRifeModel
    || (videoForm.action === "lipsync" && (!filePickers.lipSyncAudioPath.trim() || !museReady || videoMetrics.selectedDuration <= 0 || videoMetrics.selectedDuration > 30))
    || (videoForm.action === "facefusion" && (!filePickers.faceFusionSourcePath.trim() || toolState.faceFusionStatus?.state !== "installed"))
    || (isWan21 && !videoForm.wan21Prompt.trim())
    || (isWan22 && !videoForm.wan22Prompt.trim());

  const selectedTool = workspaceTool("video", videoForm.action);
  const actionLabel = isGenerativeVideo ? "Generate video"
    : videoForm.action === "trim_mp4" ? "Export trimmed video"
    : ["facefusion", "lipsync"].includes(videoForm.action) ? "Process selection" : selectedTool?.label ?? "Run action";
  const currentJob = videoJobs.currentJob;
  const status = generationStatus || (!reviewingResult && videoForm.action === "lipsync" && museReady === false && !currentJob ? (
    <SidebarAlert severity="setup" title="Lip Sync model missing" actions={<Button type="button" onClick={onOpenMuseTalkSetup}>Set up model</Button>}><p>Install MuseTalk in Settings to use Lip Sync.</p></SidebarAlert>
  ) : !reviewingResult && needsUpscaleSetup && currentJob?.kind !== "running" ? (
    <SidebarAlert severity="setup" title={isRife ? "Interpolation model missing" : "Upscale model missing"}
      detail={[isRife ? "RIFE" : "Real-ESRGAN", setupModel].filter(Boolean).join(" · ")}
      actions={<Button type="button" onClick={() => onOpenUpscaleSetup()}>Set up model</Button>}>
      <p>Set up the selected model to process this video.</p>
    </SidebarAlert>
  ) : currentJob ? (
    <VideoJobAlert key={currentJob.kind === "saved" ? currentJob.outputPath : currentJob.kind}
      job={currentJob}
      cancelLabel={isGenerativeVideo ? "Cancel generation" : "Cancel"} step={currentJob.kind === "running" ? currentJob.step : jobStep} progress={currentJob.kind === "running" ? currentJob.progress : jobProgress}
      successTitle={isUpscale || isFlash ? "Video saved" : undefined}
      onCancel={videoJobs.cancel} onRetry={videoJobs.runJob} retryDisabled={runDisabled} />
  ) : null);

  const showRunAction = !needsUpscaleSetup && !missingFlash && (!currentJob || currentJob.kind === "saved");
  const runAction = showRunAction && (
    <PrimaryButton type="button" className={isFlash ? "flashvsr-export" : undefined} disabled={runDisabled} onClick={videoJobs.runJob}>
      {actionLabel}
    </PrimaryButton>
  );
  const actionSettings = !isChooser && !isFlash && !generationResult && !reviewingResult && videoForm.action !== "transcribe" && hasSetup && (
    <VideoActionSettings
      videoForm={videoForm}
      videoMedia={videoMedia}
      toolState={toolState}
      filePickers={filePickers}
      derivedState={derivedState}
      faceFusionSourceSrc={faceFusionSourceSrc}
      faceFusionSourceName={faceFusionSourceName}
      preferredModelDevice={preferredModelDevice}
      isComparingModels={modelCompare.isComparingModels}
      hasCurrentVideoComparison={modelCompare.hasCurrentVideoComparison}
      onCompareModels={modelCompare.compareModels}
      onViewLastComparison={modelCompare.viewLastComparison} />
  );

  return (
    <WorkspaceInspector title={generationResult ? "Generated video" : isGenerativeVideo ? "WAN" : isTrim ? "Trim" : captionSettings ? "Subtitle settings" : selectedTool?.label ?? "Video"} status={status}
      fileName={(reviewingResult || generationResult) && currentJob?.kind === "saved" ? fileName(currentJob.outputPath) : videoForm.outputName}
      fileExtension={isCaptionTool ? transcription.exportExtension : videoForm.action === "social_export" ? socialExtension(videoForm.socialFormat) : outputExtension(videoForm.action, videoForm.audioFormat)}
      fileNameLocked={Boolean(reviewingResult || generationResult || videoJobs.isRunning || (isCaptionTool && transcription.busy))}
      hideFileName={isChooser} onFileNameChange={videoForm.setOutputName} description={selectedTool?.description}
      actions={isChooser ? <SecondaryButton type="button" className="upscale-compare-all"
        disabled={!videoMedia.metadata || videoMedia.isLoading || upscaleChecksPending || modelCompare.isComparingModels || videoJobs.isRunning || !(installed.realesrgan || installed.flashvsr)}
        onClick={() => void modelCompare.compareAllModels()}>Compare all models</SecondaryButton>
        : missingFlash && !reviewingResult ? <SecondaryButton type="button" onClick={() => onOpenUpscaleSetup("flashvsr")}>Setup model</SecondaryButton>
        : captionSettings ? <SubtitleSettingsActions tools={transcription} formId={groupingFormId} onOpenFonts={onOpenFonts} />
        : videoForm.action === "video_effects" ? <VideoEffectsExport tools={transcription} />
        : reviewingResult ? resultReviewActions : !isGenerativeVideo && videoForm.action !== "transcribe" && (
        <>{videoForm.action === "facefusion" && <SecondaryButton type="button" disabled={videoJobs.isRunning} onClick={filePickers.chooseFaceFusionSource}>
          {filePickers.faceFusionSourcePath ? "Replace image" : "Choose image"}
        </SecondaryButton>}{resultReviewActions}{runAction}</>
      )}>
      {isTrim && (
        <VideoTrimSettings start={videoInteraction.trimStart} end={videoInteraction.trimEnd} duration={videoMetrics.duration}
            disabled={!videoMedia.metadata || videoMedia.isLoading} onStart={onTrimStart} onEnd={onTrimEnd} />
      )}

      {isChooser && <UpscaleChooser available={installed} disabled={videoJobs.isRunning}
        flashSupported={/Linux/i.test(navigator.userAgent)}
        pending={{ realesrgan: !toolState.checks.realesrgan || toolState.checks.realesrgan === "checking",
          flashvsr: !toolState.checks.flashvsr || toolState.checks.flashvsr === "checking" }}
        onChoose={engine => {
          if (engine === "realesrgan" && !toolState.models.some(model => model.name === videoForm.selectedModel)) {
            videoForm.setSelectedModel(toolState.models[0].name);
          }
          videoForm.setAction(engine === "flashvsr" ? "flashvsr_upscale" : "realesrgan_upscale");
        }} onSetup={onOpenUpscaleSetup} />}
      {isFlash && !reviewingResult && <FlashVsrSettings form={videoForm} source={videoMedia.metadata}
        devices={toolState.cudaDevices} preferredDevice={cudaPreference(preferredModelDevice, toolState.devices, toolState.cudaDevices)}
        disabled={videoJobs.isRunning} />}
      {generationResult}
      {reviewControls}

      {isCaptionTool && <SubtitleOptions tools={transcription} groupingFormId={captionSettings ? groupingFormId : undefined} />}
      {isCaptionTool && (captionSettings ? (
        <details className="video-output-disclosure"><summary>Transcription setup</summary><TranscriptionTools tools={transcription} /></details>
      ) : <TranscriptionTools tools={transcription} />)}
      {videoForm.action === "video_effects" && <VideoEffectsControls tools={transcription} />}
      {actionSettings && (isGenerativeVideo ? (
        <fieldset className="video-generation-settings" aria-label="Generation settings" disabled={videoJobs.isRunning}>
          {actionSettings}
        </fieldset>
      ) : <div className="video-tool-settings">{actionSettings}</div>)}

      {!isChooser && !isTrim && !reviewingResult && !isGenerativeVideo && !["facefusion", "contact_sheet", "video_effects"].includes(videoForm.action) && videoMedia.metadata && (
        <div className="panel">
          <h2>Selection</h2>
          <p className="selection-time">{formatTimecode(videoInteraction.trimStart)} – {formatTimecode(videoInteraction.trimEnd)}</p>
          <p>{selectedFramesLabel}</p>
        </div>
      )}
    </WorkspaceInspector>
  );
}
