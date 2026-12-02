import { WorkspaceInspector } from "@/components/workspace-inspector";
import { SidebarAlert } from "@/components/sidebar-alert";
import { workspaceTool } from "@/lib/workspace-tools";
import { VideoEffectsControls } from "./video-effects-controls";
import type { Transcription } from "@/hooks/use-transcription";
import { SubtitleOptions, SubtitleSettingsActions, TranscriptionTools } from "@/components/transcription-tools";
import { useEffect, useId, type ReactNode } from "react";
import { FormRow, PrimaryButton, SecondaryButton } from "@/components/app-controls";
import { VideoActionSettings } from "@/components/sidebars/video-action-settings";
import { VideoTrimSettings } from "@/components/sidebars/video-trim-settings";
import { VideoJobAlert } from "@/components/sidebars/video-job-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  rangeFitted: boolean;
  canFitRange: boolean;
  onFitRange: () => void;
  onFullRange: () => void;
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
  rangeFitted,
  canFitRange,
  onFitRange,
  onFullRange,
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
  const captionSettings = videoForm.action === "transcribe" && Boolean(transcription.project && transcription.duration);
  const groupingFormId = useId();
  const hasSetup = !isTrim && !["extract_frame", "video_effects"].includes(videoForm.action);
  const isWan21 = videoForm.action === "wan21_generate";
  const isWan22 = videoForm.action === "wan22_generate";
  const isGenerativeVideo = isWan21 || isWan22;
  const isUpscale = videoForm.action === "realesrgan_upscale";
  const missingUpscaleModel = isUpscale && (!toolState.tools?.realesrgan || !toolState.models.some(model => model.name === videoForm.selectedModel));
  const needsUpscaleSetup = missingUpscaleModel && toolState.checks.realesrgan === "checked" && !!videoMedia.metadata;
  const runDisabled = videoForm.isRunning
    || (!isGenerativeVideo && (!videoMedia.metadata || videoMedia.isLoading))
    || (isTrim && videoMetrics.selectedDuration <= 0)
    || (videoForm.action === "contact_sheet" && (
      !validContactSheetFrameCount(Number(videoForm.contactSheetFrameCount))
      || videoInteraction.trimEnd <= videoInteraction.trimStart
    ))
    || missingUpscaleModel
    || (videoForm.action === "facefusion" && !filePickers.faceFusionSourcePath.trim())
    || (isWan21 && !videoForm.wan21Prompt.trim())
    || (isWan22 && !videoForm.wan22Prompt.trim());

  const selectedTool = workspaceTool("video", videoForm.action);
  const actionLabel = isGenerativeVideo ? "Generate video"
    : videoForm.action === "trim_mp4" ? "Export trimmed video"
    : selectedTool?.label ?? "Run action";
  const currentJob = videoJobs.currentJob;
  const cancel = isUpscale || videoForm.action === "rife_interpolate" ? videoJobs.cancelUpscale
    : videoForm.action === "facefusion" ? videoJobs.cancelFaceFusion
    : isWan22 ? videoJobs.cancelWan22
    : isWan21 ? videoJobs.cancelWan21 : undefined;
  const status = generationStatus || (!reviewingUpscale && needsUpscaleSetup && currentJob?.kind !== "running" ? (
    <SidebarAlert severity="setup" title="Upscale model missing"
      detail={["Real-ESRGAN", videoForm.selectedModel].filter(Boolean).join(" · ")}
      actions={<Button type="button" onClick={onOpenUpscaleSetup}>Set up model</Button>}>
      <p>Install {videoForm.selectedModel ? "the selected model" : "an upscale model"} to run this video.</p>
    </SidebarAlert>
  ) : currentJob ? (
    <VideoJobAlert key={currentJob.kind === "saved" ? currentJob.outputPath : currentJob.kind}
      job={currentJob} action={actionLabel} step={jobStep} progress={jobProgress}
      successTitle={isUpscale ? "Video saved" : undefined}
      onCancel={cancel} onRetry={videoJobs.runJob} retryDisabled={runDisabled || transcription.busy} />
  ) : null);

  const outputName = (
    <FormRow label="Name">
      <Input value={videoForm.outputName} onChange={(event) => videoForm.setOutputName(event.currentTarget.value)} />
    </FormRow>
  );
  const showRunAction = !needsUpscaleSetup && (!currentJob || currentJob.kind === "saved");
  const runAction = showRunAction && (
    <PrimaryButton type="button" disabled={runDisabled || transcription.busy} onClick={videoJobs.runJob}>
      {actionLabel}
    </PrimaryButton>
  );
  const actionSettings = !generationResult && !reviewingUpscale && videoForm.action !== "transcribe" && hasSetup && (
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
    <WorkspaceInspector title={generationResult ? "Generated video" : isGenerativeVideo ? "Generate video" : isTrim ? "Trim" : captionSettings ? "Subtitle settings" : selectedTool?.label ?? "Video"} status={status}
      description={selectedTool?.description}
      actions={captionSettings ? <SubtitleSettingsActions tools={transcription} formId={groupingFormId} onOpenFonts={onOpenFonts} />
        : reviewingUpscale ? upscaleReviewActions : !isGenerativeVideo && videoForm.action !== "transcribe" && videoForm.action !== "video_effects" && (
        isTrim ? (
          <div className="video-trim-actions">
            <SecondaryButton type="button" disabled={!videoMedia.metadata || videoMedia.isLoading || (!rangeFitted && !canFitRange)}
              onClick={rangeFitted ? onFullRange : onFitRange}>
              {rangeFitted ? "Show full" : "Fit selection"}
            </SecondaryButton>
            {runAction}
          </div>
        ) : <>{upscaleReviewActions}{runAction}</>
      )}>
      {isTrim && (
        <>
          <VideoTrimSettings start={videoInteraction.trimStart} end={videoInteraction.trimEnd} duration={videoMetrics.duration}
            disabled={!videoMedia.metadata || videoMedia.isLoading} onStart={onTrimStart} onEnd={onTrimEnd} />
          <details className="video-output-disclosure">
            <summary>Output name</summary>
            {outputName}
          </details>
        </>
      )}

      {generationResult}

      {!isGenerativeVideo && !reviewingUpscale && <SubtitleOptions tools={transcription} groupingFormId={captionSettings ? groupingFormId : undefined} />}
      {videoForm.action === "transcribe" && (captionSettings ? (
        <details className="video-output-disclosure"><summary>Transcription setup</summary><TranscriptionTools tools={transcription} /></details>
      ) : <TranscriptionTools tools={transcription} />)}
      {videoForm.action === "video_effects" && <VideoEffectsControls tools={transcription} />}
      {actionSettings && (isGenerativeVideo ? (
        <details className="video-output-disclosure"><summary>Generation settings</summary>{actionSettings}</details>
      ) : <div className="panel"><h2>Setup</h2>{actionSettings}</div>)}

      {!generationResult && !reviewingUpscale && !isTrim && videoForm.action !== "transcribe" && videoForm.action !== "video_effects" && <div className="panel">
        <h2>Output</h2>
        {outputName}
      </div>}
      {!isTrim && !reviewingUpscale && !isGenerativeVideo && videoMedia.metadata && (
        <div className="panel">
          <h2>Selection</h2>
          <p className="selection-time">{formatTimecode(videoInteraction.trimStart)} – {formatTimecode(videoInteraction.trimEnd)}</p>
          <p>{selectedFramesLabel}</p>
        </div>
      )}
    </WorkspaceInspector>
  );
}
