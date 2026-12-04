import { WorkspaceInspector } from "@/components/workspace-inspector";
import { SidebarAlert } from "@/components/sidebar-alert";
import { faceFusionUnavailable, faceFusionUnavailableMessage, workspaceTool } from "@/lib/workspace-tools";
import { VideoEffectsControls, VideoEffectsExport } from "./video-effects-controls";
import type { Transcription } from "@/hooks/use-transcription";
import { SubtitleOptions, SubtitleSettingsActions, TranscriptionTools } from "@/components/transcription-tools";
import { useEffect, useId, type ReactNode } from "react";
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
import { fileName, formatTimecode, localAssetSrc } from "@/lib/media-utils";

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
  onOpenUpscaleSetup: () => void;
  onOpenFonts: () => void;
  generationStatus: ReactNode;
  generationResult: ReactNode;
  reviewingUpscale: boolean;
  upscaleReviewActions: ReactNode;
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
  onOpenFonts,
  generationStatus,
  generationResult,
  reviewingUpscale,
  upscaleReviewActions,
  jobProgress,
  jobStep,
}: VideoSidebarProps) {
  useEffect(() => { transcription.videoEffects.update({enabled:videoForm.action === "video_effects"}); }, [videoForm.action,videoMedia.inputPath]);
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
  const isUpscale = videoForm.action === "realesrgan_upscale";
  const missingUpscaleModel = isUpscale && (!toolState.tools?.realesrgan || !toolState.models.some(model => model.name === videoForm.selectedModel));
  const isRife = videoForm.action === "rife_interpolate";
  const missingRifeModel = isRife && (!toolState.tools?.rife || !toolState.rifeModels.some(model => model.name === videoForm.selectedRifeModel));
  const needsUpscaleSetup = (missingUpscaleModel && toolState.checks.realesrgan === "checked" ||
    missingRifeModel && toolState.checks.rife === "checked") && !!videoMedia.metadata;
  const setupModel = isRife ? videoForm.selectedRifeModel : videoForm.selectedModel;
  const unavailable = videoForm.action === "facefusion" && faceFusionUnavailable();
  const runDisabled = unavailable || videoJobs.isRunning
    || (!isGenerativeVideo && (!videoMedia.metadata || videoMedia.isLoading))
    || (isTrim && videoMetrics.selectedDuration <= 0)
    || (videoForm.action === "contact_sheet" && (
      !validContactSheetFrameCount(Number(videoForm.contactSheetFrameCount))
      || videoInteraction.trimEnd <= videoInteraction.trimStart
    ))
    || missingUpscaleModel
    || missingRifeModel
    || (videoForm.action === "facefusion" && !filePickers.faceFusionSourcePath.trim())
    || (isWan21 && !videoForm.wan21Prompt.trim())
    || (isWan22 && !videoForm.wan22Prompt.trim());

  const selectedTool = workspaceTool("video", videoForm.action);
  const actionLabel = isGenerativeVideo ? "Generate video"
    : videoForm.action === "trim_mp4" ? "Export trimmed video"
    : videoForm.action === "facefusion" ? "Process selection" : selectedTool?.label ?? "Run action";
  const currentJob = videoJobs.currentJob;
  const status = unavailable ? <SidebarAlert severity="setup" title={faceFusionUnavailableMessage}>
    <p>FaceFusion setup and processing are unavailable in the Linux build of Xtudio.</p>
  </SidebarAlert> : generationStatus || (!reviewingUpscale && needsUpscaleSetup && currentJob?.kind !== "running" ? (
    <SidebarAlert severity="setup" title={isRife ? "Interpolation model missing" : "Upscale model missing"}
      detail={[isRife ? "RIFE" : "Real-ESRGAN", setupModel].filter(Boolean).join(" · ")}
      actions={<Button type="button" onClick={onOpenUpscaleSetup}>Set up model</Button>}>
      <p>Set up the selected model to process this video.</p>
    </SidebarAlert>
  ) : currentJob ? (
    <VideoJobAlert key={currentJob.kind === "saved" ? currentJob.outputPath : currentJob.kind}
      job={currentJob}
      cancelLabel={isGenerativeVideo ? "Cancel generation" : "Cancel"} step={currentJob.kind === "running" ? currentJob.step : jobStep} progress={currentJob.kind === "running" ? currentJob.progress : jobProgress}
      successTitle={isUpscale ? "Video saved" : undefined}
      onCancel={videoJobs.cancel} onRetry={videoJobs.runJob} retryDisabled={runDisabled} />
  ) : null);

  const showRunAction = !unavailable && !needsUpscaleSetup && (!currentJob || currentJob.kind === "saved");
  const runAction = showRunAction && (
    <PrimaryButton type="button" disabled={runDisabled} onClick={videoJobs.runJob}>
      {actionLabel}
    </PrimaryButton>
  );
  const actionSettings = !unavailable && !generationResult && !reviewingUpscale && videoForm.action !== "transcribe" && hasSetup && (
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
      fileName={(reviewingUpscale || generationResult) && currentJob?.kind === "saved" ? fileName(currentJob.outputPath) : videoForm.outputName}
      fileNameLocked={Boolean(reviewingUpscale || generationResult || videoJobs.isRunning || (isCaptionTool && transcription.busy))}
      onFileNameChange={videoForm.setOutputName} description={selectedTool?.description}
      actions={captionSettings ? <SubtitleSettingsActions tools={transcription} formId={groupingFormId} onOpenFonts={onOpenFonts} />
        : videoForm.action === "video_effects" ? <VideoEffectsExport tools={transcription} />
        : reviewingUpscale ? upscaleReviewActions : !isGenerativeVideo && videoForm.action !== "transcribe" && (
        <>{!unavailable && videoForm.action === "facefusion" && <SecondaryButton type="button" disabled={videoJobs.isRunning} onClick={filePickers.chooseFaceFusionSource}>
          {filePickers.faceFusionSourcePath ? "Replace image" : "Choose image"}
        </SecondaryButton>}{upscaleReviewActions}{runAction}</>
      )}>
      {isTrim && (
        <VideoTrimSettings start={videoInteraction.trimStart} end={videoInteraction.trimEnd} duration={videoMetrics.duration}
            disabled={!videoMedia.metadata || videoMedia.isLoading} onStart={onTrimStart} onEnd={onTrimEnd} />
      )}

      {generationResult}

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

      {!isTrim && !reviewingUpscale && !isGenerativeVideo && !["facefusion", "contact_sheet", "video_effects"].includes(videoForm.action) && videoMedia.metadata && (
        <div className="panel">
          <h2>Selection</h2>
          <p className="selection-time">{formatTimecode(videoInteraction.trimStart)} – {formatTimecode(videoInteraction.trimEnd)}</p>
          <p>{selectedFramesLabel}</p>
        </div>
      )}
    </WorkspaceInspector>
  );
}
