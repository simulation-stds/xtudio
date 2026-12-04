import { useState } from "react";
import { VideoEffectsComparison } from "@/components/previews/video-effects-comparison";
import { SubtitleCaption, SubtitleEditor, SubtitleTimeline } from "@/components/transcription-tools";
import type { Transcription } from "@/hooks/use-transcription";
import { LogPanel } from "@/components/log-panel";
import { PrimaryButton, SecondaryButton, SwitchRow } from "@/components/app-controls";
import { GenerationSummary, GenerativePromptBox, ModelPicker } from "@/components/generative-controls";
import { SidebarAlert } from "@/components/sidebar-alert";
import { SavedOutputAlert } from "@/components/saved-output-alert";
import { PreviewRangeActions } from "@/components/previews/video-player-shell";
import { VideoPreview } from "@/components/previews/video-preview";
import { VideoResultCompare } from "@/components/previews/video-result-compare";
import { MediaSourceBar } from "@/components/previews/media-source-bar";
import { VideoSourceBar } from "@/components/previews/video-source-bar";
import { VideoSidebar } from "@/components/sidebars/video-sidebar";
import type { useDerivedUiState } from "@/hooks/use-derived-ui-state";
import type { useFilePickers } from "@/hooks/use-file-pickers";
import type { useModelCompare } from "@/hooks/use-model-compare";
import { useNativeMediaDrop } from "@/hooks/use-native-media-drop";
import type { useToolState } from "@/hooks/use-tool-state";
import type { useVideoForm } from "@/hooks/use-video-form";
import type { getVideoSelectionMetrics, useVideoInteractionState } from "@/hooks/use-video-interaction-state";
import type { useVideoJobs } from "@/hooks/use-video-jobs";
import type { useVideoMedia } from "@/hooks/use-video-media";
import type { useVideoPlayback } from "@/hooks/use-video-playback";
import type { useVideoTimeline } from "@/hooks/use-video-timeline";
import { estimateVideoEta } from "@/lib/eta";
import { fileName, formatTimecode, imageSource, localAssetSrc } from "@/lib/media-utils";

const wanModels = [
  { value: "wan21_generate", label: "WAN 2.1" },
  { value: "wan22_generate", label: "WAN 2.2" },
];

type VideoWorkspaceProps = {
  transcription: Transcription;
  videoInteraction: ReturnType<typeof useVideoInteractionState>;
  videoMetrics: ReturnType<typeof getVideoSelectionMetrics>;
  videoMedia: ReturnType<typeof useVideoMedia>;
  videoForm: ReturnType<typeof useVideoForm>;
  videoTimeline: ReturnType<typeof useVideoTimeline>;
  videoPlayback: ReturnType<typeof useVideoPlayback>;
  videoJobs: ReturnType<typeof useVideoJobs>;
  toolState: ReturnType<typeof useToolState>;
  filePickers: ReturnType<typeof useFilePickers>;
  modelCompare: ReturnType<typeof useModelCompare>;
  derivedState: ReturnType<typeof useDerivedUiState>;
  preferredModelDevice: string;
  log: string[];
  onRetryToolChecks?: () => void;
  onOpenUpscaleSetup: () => void;
  onOpenFonts: () => void;
  onOpenWanSetup: () => void;
  jobProgress: number;
  jobStep: string;
  appendLog: (message: string) => void;
};

export function VideoWorkspace({
  transcription,
  videoInteraction,
  videoMetrics,
  videoMedia,
  videoForm,
  videoTimeline,
  videoPlayback,
  videoJobs,
  toolState,
  filePickers,
  modelCompare,
  derivedState,
  preferredModelDevice,
  log,
  onRetryToolChecks,
  onOpenUpscaleSetup,
  onOpenFonts,
  onOpenWanSetup,
  jobProgress,
  jobStep,
  appendLog,
}: VideoWorkspaceProps) {
  const [editRange, setEditRange] = useState(false);
  const [showRunningSetup, setShowRunningSetup] = useState(false);
  const [generationSetupPath, setGenerationSetupPath] = useState("");
  const [comparingUpscale, setComparingUpscale] = useState(false);
  const isTrim = videoForm.action === "trim_mp4";
  const upscaleResult = videoForm.action === "realesrgan_upscale" && videoJobs.currentJob?.kind === "saved" ? videoJobs.currentJob : null;
  const reviewingUpscale = Boolean(upscaleResult && videoMedia.inputPath === upscaleResult.outputPath);
  const upscaleReviewActions = upscaleResult && (
    <SecondaryButton type="button" disabled={videoMedia.isLoading} onClick={() => {
      if (reviewingUpscale) {
        setComparingUpscale(value => !value);
      } else {
        setComparingUpscale(true);
        void videoMedia.loadVideo(upscaleResult.outputPath);
      }
    }}>{reviewingUpscale && comparingUpscale ? "Done comparing" : "Compare result"}</SecondaryButton>
  );
  const isWan22 = videoForm.action === "wan22_generate";
  const isGenerating = isWan22 || videoForm.action === "wan21_generate";
  const generated = videoJobs.generatedVideo;
  const currentGeneration = videoMedia.metadata && generated?.action === videoForm.action && generated.path === videoMedia.inputPath ? generated : null;
  const reviewingGeneration = Boolean(currentGeneration && currentGeneration.path !== generationSetupPath && !videoJobs.isRunning);
  const referencePath = filePickers.wan22ReferencePath;
  const wanReference = referencePath ? [{ id: referencePath, path: referencePath, name: fileName(referencePath), src: localAssetSrc(referencePath) }] : [];
  const modelCheck = toolState.checks[isWan22 ? "wan22" : "wan21"];
  const wanStatus = isWan22 ? toolState.wan22Status : toolState.wan21Status;
  const nativeWan21 = !isWan22 && toolState.wan21Status?.managedRuntime;
  const modelReady = modelCheck === "checked" && Boolean(
    wanStatus?.runtimeReady && wanStatus.modelReady && (!nativeWan21 || wanStatus.cudaReady),
  );
  const modelLabel = isWan22 ? "WAN 2.2" : "WAN 2.1";
  const canReplaceReference = isWan22 && !videoJobs.isRunning && !reviewingGeneration;
  function dropReference(paths: string[]) {
    const path = paths.find(candidate => /\.(png|jpe?g|webp|bmp)$/i.test(candidate));
    if (path) filePickers.setWan22Reference(path);
  }
  const referenceDrop = useNativeMediaDrop<HTMLFormElement>(dropReference, !canReplaceReference);
  const composer = isGenerating && !reviewingGeneration && (
    <GenerativePromptBox prompt={isWan22 ? videoForm.wan22Prompt : videoForm.wan21Prompt}
      placeholder="Describe the video you want to generate…" submitTitle="Generate video"
      isRunning={videoJobs.isRunning} disabled={!modelReady}
      onPromptChange={isWan22 ? videoForm.setWan22Prompt : videoForm.setWan21Prompt}
      onSubmit={() => { setShowRunningSetup(false); void videoJobs.runJob(); }} onCancel={videoJobs.cancel}
      attachments={isWan22 ? {
        references: wanReference,
        onChoose: filePickers.chooseWan22Reference,
        onRemove: filePickers.clearWan22Reference,
        onDrop: event => dropReference(Array.from(event.dataTransfer.files).map(file => (file as File & { path?: string }).path || "")),
        dropTarget: referenceDrop.dropTarget,
        dragging: referenceDrop.dragging,
        chooseLabel: wanReference.length ? "Replace reference image" : "Add reference image",
        help: "WAN 2.2 supports one optional reference image.",
      } : undefined}
      modelPicker={<ModelPicker value={videoForm.action} options={wanModels} onChange={next => {
        if (next === "wan22_generate" && !videoForm.wan22Prompt) videoForm.setWan22Prompt(videoForm.wan21Prompt);
        if (next === "wan21_generate" && !videoForm.wan21Prompt) videoForm.setWan21Prompt(videoForm.wan22Prompt);
        videoForm.setAction(next);
      }} />} />
  );
  const generationStatus = !isGenerating ? null : reviewingGeneration && currentGeneration ? (
    <SavedOutputAlert key={currentGeneration.path} path={currentGeneration.path} title="Result ready" />
  ) : !modelReady && !videoJobs.isRunning ? (
    <SidebarAlert severity={modelCheck === "checked" ? "setup" : "ready"}
      title={modelCheck === "failed" ? `Could not check ${modelLabel}` : modelCheck === "checked" ? `${modelLabel} setup required` : `Checking ${modelLabel}`}
      actions={modelCheck === "failed" ? <SecondaryButton type="button" onClick={onRetryToolChecks}>Retry check</SecondaryButton>
        : modelCheck === "checked" && <PrimaryButton type="button" onClick={onOpenWanSetup}>Set up model</PrimaryButton>}>
      {modelCheck === "checked" && wanStatus?.message && <p>{wanStatus.message}</p>}
    </SidebarAlert>
  ) : generated && !videoJobs.isRunning && videoJobs.currentJob?.kind === "saved" ? (
    <SecondaryButton type="button" onClick={() => {
      setGenerationSetupPath("");
      if (videoMedia.inputPath !== generated.path) void videoMedia.loadVideo(generated.path);
    }}>Review result</SecondaryButton>
  ) : null;
  const hasVideoPreview = !isGenerating || Boolean(videoMedia.metadata);
  const isCaptionTool = videoForm.action === "transcribe";
  const captionsOpen = isCaptionTool && Boolean(transcription.displayProject && transcription.duration > 0 && transcription.tab === "subtitles");
  const fitRange = () => void videoMedia.loadPreviewRange(videoInteraction.trimStart, videoInteraction.trimEnd);
  const showFullRange = () => void videoMedia.loadPreviewRange(0, videoMetrics.duration);
  const eta = estimateVideoEta({
    action: videoForm.action,
    metadata: videoMedia.metadata,
    selectedDuration: videoMetrics.selectedDuration,
    selectedModel: videoForm.selectedModel,
    selectedRifeModel: videoForm.selectedRifeModel,
    selectedDevice: videoForm.selectedDevice,
    tileSize: videoForm.tileSize,
    threads: videoForm.threads,
    preferredModelDevice,
    devices: toolState.devices,
    rifeMultiplier: videoForm.rifeMultiplier,
    rifeTtaSpatial: videoForm.rifeTtaSpatial,
    rifeTtaTemporal: videoForm.rifeTtaTemporal,
    rifeUhd: videoForm.rifeUhd,
    faceFusionProcessor: videoForm.faceFusionProcessor,
    faceFusionProvider: videoForm.faceFusionProvider,
  });

  return (
    <section className="workspace video-workspace" data-captions-open={captionsOpen || undefined}>
      <VideoSidebar
        transcription={transcription}
        videoInteraction={videoInteraction}
        videoMetrics={videoMetrics}
        videoMedia={videoMedia}
        videoForm={videoForm}
        videoJobs={videoJobs}
        toolState={toolState}
        filePickers={filePickers}
        modelCompare={modelCompare}
        derivedState={derivedState}
        preferredModelDevice={preferredModelDevice}
        onTrimStart={videoPlayback.setStart}
        onTrimEnd={videoPlayback.setEnd}
        onOpenUpscaleSetup={onOpenUpscaleSetup}
        onOpenFonts={onOpenFonts}
        generationStatus={generationStatus}
        generationResult={reviewingGeneration && currentGeneration && (
          <GenerationSummary prompt={currentGeneration.prompt} references={currentGeneration.references.map(fileName)} model={modelLabel} />
        )}
        reviewingUpscale={reviewingUpscale}
        upscaleReviewActions={upscaleReviewActions}
        jobProgress={jobProgress}
        jobStep={jobStep} />
      {isGenerating && videoJobs.currentJob?.kind === "running" && !showRunningSetup ? (
        <div className="media-workspace-main">
          <MediaSourceBar name={modelLabel} metadata="Local generation"
            actions={<SecondaryButton type="button" onClick={() => setShowRunningSetup(true)}>Back to tool</SecondaryButton>} />
        </div>
      ) : hasVideoPreview ? <div className="media-workspace-main">
        <VideoSourceBar media={videoMedia}
          onBackToTool={reviewingGeneration && currentGeneration ? () => setGenerationSetupPath(currentGeneration.path)
            : reviewingUpscale && upscaleResult ? async () => {
              setComparingUpscale(false);
              await videoMedia.loadVideo(upscaleResult.inputPath);
              videoInteraction.setTrimStart(upscaleResult.sourceStart);
              videoInteraction.setTrimEnd(upscaleResult.sourceEnd);
            } : captionsOpen ? () => transcription.setTab("log") : undefined}
          canOpenProject={isCaptionTool && Boolean(videoMedia.metadata) && !transcription.busy && !transcription.blocked && !transcription.isGroupingPreview}
          onOpenProject={() => void transcription.importProject()} />
        <div className="preview-stack video-preview-stack">
          <VideoPreview
            caption={reviewingUpscale && upscaleResult ? comparingUpscale && videoMedia.previewSrc && (
              <VideoResultCompare key={upscaleResult.outputPath} sourcePath={upscaleResult.inputPath} sourceStart={upscaleResult.sourceStart}
                resultRef={videoInteraction.videoRef} resultSrc={videoMedia.previewSrc} />
            ) : isCaptionTool ? <SubtitleCaption tools={transcription} />
              : videoForm.action === "video_effects" && <VideoEffectsComparison tools={transcription} videoRef={videoInteraction.videoRef} />}
            videoRef={videoInteraction.videoRef}
            timelineRef={videoInteraction.timelineRef}
            thumbnailGridRef={videoInteraction.thumbnailGridRef}
            videoSrc={videoMedia.previewSrc}
            isVideoMuted={videoInteraction.isVideoMuted}
            loopPlayback={videoInteraction.loopPlayback && !videoMetrics.shouldPlaySelection}
            metadata={videoMedia.metadata}
            loading={videoMedia.isLoading}
            isVideoPlaying={videoInteraction.isVideoPlaying}
            currentTime={videoMedia.currentTime}
            duration={videoMetrics.duration}
            visibleStart={videoTimeline.visibleStart}
            visibleDuration={videoTimeline.visibleDuration}
            visibleEnd={videoTimeline.visibleEnd}
            hoverPercent={videoTimeline.hoverPercent}
            timelineHoverTime={videoInteraction.timelineHoverTime}
            currentPercent={videoTimeline.currentPercent}
            trimStartPercent={videoTimeline.trimStartPercent}
            trimEndPercent={videoTimeline.trimEndPercent}
            thumbnails={videoMedia.thumbnails}
            waveformUrl={videoMedia.waveformUrl}
            showTrim={!reviewingUpscale && (isTrim || editRange)}
            onCanPlay={() => {
              if (videoInteraction.previewCanPlayLoggedRef.current) return;
              videoInteraction.previewCanPlayLoggedRef.current = true;
              appendLog("Preview video can play.");
            }}
            onError={videoPlayback.reportVideoError}
            onTimeUpdate={videoPlayback.handleVideoTimeUpdate}
            onPlay={() => videoInteraction.setIsVideoPlaying(true)}
            onPause={() => videoInteraction.setIsVideoPlaying(false)}
            onEnded={() => videoInteraction.setIsVideoPlaying(false)}
            onTogglePlayback={videoPlayback.togglePlayback}
            onToggleMute={videoPlayback.toggleMute}
            previewSettings={(
              <>
                <PreviewRangeActions
                  medium="Video" isFitted={videoTimeline.isPreviewFitted} canFit={videoTimeline.canFitSelection}
                  isLoading={videoMedia.isLoading} ready={Boolean(videoMedia.metadata)}
                  onFit={fitRange} onShowFull={showFullRange} />
                {!reviewingUpscale && !isTrim && (
                  <SwitchRow checked={editRange} onCheckedChange={setEditRange}>
                    Show trim handles
                  </SwitchRow>
                )}
                <SwitchRow
                  checked={videoInteraction.playSelectionOnly}
                  onCheckedChange={videoInteraction.setPlaySelectionOnly}
                  help="When enabled, playback starts at the trim start and stops at the trim end unless the full video is selected."
                >
                  Play selection only
                </SwitchRow>
                <SwitchRow
                  checked={videoInteraction.loopPlayback}
                  onCheckedChange={videoInteraction.setLoopPlayback}
                  help="When enabled, playback restarts automatically when the preview reaches the end of the selected range or full video."
                >
                  Loop playback
                </SwitchRow>
              </>
            )}
            onUpdateTimelineHover={videoPlayback.updateTimelineHover}
            onClearTimelineHover={() => videoInteraction.setTimelineHoverTime(null)}
            onScrubTimeline={videoPlayback.scrubTimeline}
            onSeek={videoPlayback.seek}
            onStartTrimDrag={videoPlayback.startTrimDrag}
            onUpdateTrimDrag={videoPlayback.updateTrimDrag}
            onStopTrimDrag={videoPlayback.stopTrimDrag}
            formatTime={formatTimecode}
            imageSource={imageSource} />
          {isCaptionTool && (
            <SubtitleTimeline tools={transcription} visibleStart={videoTimeline.visibleStart} visibleEnd={videoTimeline.visibleEnd} />
          )}
          {composer}
        </div>
      </div> : <div className="generation-stage">{composer}</div>}
      {captionsOpen && <SubtitleEditor tools={transcription} key={transcription.source} />}
      <LogPanel transcription={transcription} lines={log} onRetryToolChecks={onRetryToolChecks} eta={eta} progress={jobProgress} step={jobStep} />
    </section>
  );
}
