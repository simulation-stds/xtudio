import type { LogEntry } from "@/lib/job-log";
import { SkinEnhanceActions, SkinEnhanceControls, SkinEnhanceStatus } from "@/components/sidebars/skin-enhance-controls";
import { useEffect, useState } from "react";
import { VosrControls, VosrJobStatus, VosrReviewActions } from "@/components/sidebars/vosr-controls";
import { useSkinMaskEditor } from "@/components/previews/skin-mask-editor";
import { fileName, localAssetSrc } from "@/lib/media-utils";
import { ImagePreview } from "@/components/previews/image-preview";
import { GenerationSummary, GenerativePromptBox, ModelPicker } from "@/components/generative-controls";
import { ImageSidebar } from "@/components/sidebars/image-sidebar";
import { LogPanel } from "@/components/log-panel";
import { SidebarAlert } from "@/components/sidebar-alert";
import { SavedOutputAlert } from "@/components/saved-output-alert";
import { FLUX2_MAX_REFERENCES, type useImageTools } from "@/hooks/use-image-tools";
import type { RealEsrganDevice, VosrDevice } from "@/hooks/use-tool-state";
import type { aspectRatios, ditherAlgorithms } from "@/lib/app-options";
import { estimateImageEta } from "@/lib/eta";
import { MediaSourceBar } from "@/components/previews/media-source-bar";
import { PrimaryButton, SecondaryButton } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { useNativeMediaDrop } from "@/hooks/use-native-media-drop";
import { FolderOpen, Upload } from "lucide-react";

type ImageWorkspaceProps = {
  imageTools: ReturnType<typeof useImageTools>;
  aspectRatios: typeof aspectRatios;
  ditherAlgorithms: typeof ditherAlgorithms;
  ditherAlgorithmHelp: string;
  vosrReady: boolean;
  vosrMessage?: string;
  vosrInstalling: boolean;
  vosrDevices: VosrDevice[];
  onOpenVosrSetup: () => void;
  flux2Check?: "checking" | "checked" | "failed";
  flux2Ready: boolean;
  onOpenFlux2Setup: () => void;
  devices: RealEsrganDevice[];
  preferredModelDevice: string;
  log: LogEntry[];
  onRetryToolChecks?: () => void;
  jobProgress: number;
  jobStep: string;
};

export function ImageWorkspace({
  imageTools,
  aspectRatios,
  ditherAlgorithms,
  ditherAlgorithmHelp,
  vosrReady,
  vosrMessage,
  vosrInstalling,
  vosrDevices,
  onOpenVosrSetup,
  flux2Check,
  flux2Ready,
  onOpenFlux2Setup,
  devices,
  preferredModelDevice,
  log,
  onRetryToolChecks,
  jobProgress,
  jobStep,
}: ImageWorkspaceProps) {
  const [vosrSetupPath, setVosrSetupPath] = useState("");
  const [generationSetupPath, setGenerationSetupPath] = useState("");
  const [unavailablePreviewPath, setUnavailablePreviewPath] = useState("");
  const [resultInfo, setResultInfo] = useState<{ path: string; dimensions: string } | null>(null);
  const [lastReviewedSkinPath, setLastReviewedSkinPath] = useState("");
  const eta = estimateImageEta({
    imageAction: imageTools.imageAction,
    dimensions: imageTools.imageDimensions,
  });
  const isGenerating = imageTools.imageAction === "flux2";
  const generated = imageTools.flux2Result;
  const reviewingGeneration = Boolean(isGenerating && generated && generated.path !== generationSetupPath);
  const generatedResult = reviewingGeneration ? generated : null;
  const atReferenceLimit = imageTools.flux2References.length >= FLUX2_MAX_REFERENCES;
  const referenceDrop = useNativeMediaDrop<HTMLFormElement>(paths => {
    imageTools.addFlux2ReferencePaths(paths.filter(path => /\.(png|jpe?g|gif|bmp|webp|avif|apng)$/i.test(path)));
  }, !isGenerating || reviewingGeneration || imageTools.isRunningFlux2 || atReferenceLimit);
  const waitingForModel = flux2Check !== "checked";
  const generationStatus = !isGenerating ? null : imageTools.isRunningFlux2 ? (
    <SidebarAlert severity="running" title="Generating image" progress={imageTools.fluxActivity?.progress || undefined}
      detail={imageTools.fluxActivity?.sourceLabel}
      actions={<SecondaryButton type="button" disabled={imageTools.fluxActivity?.cancelling} onClick={() => void imageTools.cancelFlux2()}>Cancel generation</SecondaryButton>}>
      <p>{imageTools.fluxActivity?.cancelling ? "Cancelling…" : imageTools.fluxActivity?.step || imageTools.flux2Status}</p>
    </SidebarAlert>
  ) : generatedResult ? <SavedOutputAlert key={generatedResult.path} path={generatedResult.path} title="Result ready" />
    : waitingForModel || !flux2Ready ? (
      <SidebarAlert severity={waitingForModel ? "ready" : "setup"} title={flux2Check === "failed" ? "Could not check FLUX.2" : waitingForModel ? "Checking FLUX.2" : "FLUX.2 setup required"}
        actions={flux2Check === "failed" ? <SecondaryButton type="button" onClick={onRetryToolChecks}>Retry check</SecondaryButton>
          : !waitingForModel && <PrimaryButton type="button" onClick={onOpenFlux2Setup}>Set up model</PrimaryButton>} />
    ) : imageTools.flux2Failure ? (
      <SidebarAlert severity={imageTools.flux2Failure.cancelled ? "cancelled" : "failure"}
        title={imageTools.flux2Failure.cancelled ? "Generation cancelled" : "Generation failed"}
        actions={<PrimaryButton type="button" disabled={!imageTools.flux2Prompt.trim()} onClick={() => void imageTools.runFlux2()}>Retry</PrimaryButton>}>
        {!imageTools.flux2Failure.cancelled && <p>{imageTools.flux2Failure.message}</p>}
      </SidebarAlert>
    ) : generated && <SecondaryButton type="button" onClick={() => setGenerationSetupPath("")}>Review result</SecondaryButton>;
  const isVosr = imageTools.imageAction === "vosr";
  const isSkin = imageTools.imageAction === "skin-enhance";
  const skinEditing = (isVosr || isSkin) && imageTools.skinMaskEditing && imageTools.skinInputReady;
  const skinBusy = skinEditing && (imageTools.isEnhancingVosr || imageTools.isDetectingSkin);
  const resultPath = isVosr ? imageTools.vosrOutputPath : "";
  const reviewingVosr = Boolean(resultPath && (vosrSetupPath !== resultPath || skinEditing));
  const comparingVosrSkin = Boolean(reviewingVosr && imageTools.vosrCompareDetail && imageTools.vosrDetailPath);
  const skinFlow = isSkin || skinEditing || comparingVosrSkin;
  const savedSkinPath = skinFlow && !skinEditing && imageTools.skinSavedPath !== lastReviewedSkinPath
    ? imageTools.skinSavedPath : "";
  const mask = useSkinMaskEditor({
    active: skinEditing,
    src: imageTools.skinInputSrc,
    autoMask: skinEditing ? imageTools.detectedSkinMask : null,
    mode: imageTools.skinDetectionMode,
    onModeChange: imageTools.setSkinDetectionMode,
    crop: imageTools.skinCrop,
    onCropChange: imageTools.setSkinCrop,
    coverage: imageTools.skinMaskCoverage,
    onCoverageChange: imageTools.setSkinMaskCoverage,
    strokes: imageTools.skinStrokes,
    onStrokesChange: imageTools.setSkinStrokes,
    onDetect: imageTools.detectSkinMask,
    onClear: imageTools.clearSkinMask,
    onApply: imageTools.enhanceVosrSkin,
    onClose: () => imageTools.setSkinMaskEditing(false),
    detecting: imageTools.isDetectingSkin,
    busy: skinBusy,
  });
  const visibleResultPath = reviewingVosr ? resultPath : "";
  useEffect(() => {
    if (!resultPath) setVosrSetupPath("");
  }, [resultPath]);
  useEffect(() => {
    if (!visibleResultPath) return;
    const image = new Image();
    image.onload = () => setResultInfo({ path: visibleResultPath, dimensions: `${image.naturalWidth} × ${image.naturalHeight}` });
    image.src = localAssetSrc(visibleResultPath);
    return () => { image.onload = null; };
  }, [visibleResultPath]);
  const sourceFormat = /\.([a-z0-9]+)$/i.exec(imageTools.imageFileName)?.[1]?.toUpperCase();
  const hasSource = Boolean(imageTools.imageSrc);
  const sourceDetails = reviewingVosr
    ? resultInfo?.path === resultPath ? `${resultInfo.dimensions} · PNG` : "PNG"
    : savedSkinPath
    ? [imageTools.imageDimensions && `${imageTools.imageDimensions.width} × ${imageTools.imageDimensions.height}`, "PNG"].filter(Boolean).join(" · ")
    : hasSource
    ? [
      imageTools.imageDimensions && `${imageTools.imageDimensions.width} × ${imageTools.imageDimensions.height}`,
      sourceFormat,
    ].filter(Boolean).join(" · ")
    : "Drop an image here or browse for a file.";
  const sourceLocked = (isVosr || isSkin) && (imageTools.isRunningVosr || imageTools.isEnhancingVosr || imageTools.isDetectingSkin || imageTools.isSavingVosrBlend);
  const canDropSource = !sourceLocked && !isGenerating && !reviewingVosr;
  const { dropTarget, dragging } = useNativeMediaDrop(imageTools.loadDroppedImage, !canDropSource);
  const [webDraggingSource, setWebDraggingSource] = useState(false);
  const draggingSource = canDropSource && (dragging || webDraggingSource);

  return (
    <section className={`workspace image-workspace${skinFlow ? " skin-workspace" : ""}`}>
      <ImageSidebar
        skinFlow={skinFlow}
        skinEditing={skinEditing}
        skinProcessing={skinBusy && imageTools.isEnhancingVosr}
        skinStatus={skinFlow && <SkinEnhanceStatus tools={imageTools} showingSaved={Boolean(savedSkinPath)} />}
        skinControls={skinEditing ? mask.settings : skinFlow && <SkinEnhanceControls tools={imageTools} showingSaved={Boolean(savedSkinPath)} />}
        skinActions={skinBusy ? (
          <Button className="skin-cancel-job" variant="destructive" type="button"
            disabled={imageTools.vosrActivity?.cancelling} onClick={imageTools.cancelVosr}>Cancel</Button>
        ) : skinEditing ? mask.actions : skinFlow && (
          <SkinEnhanceActions tools={imageTools} showingSaved={Boolean(savedSkinPath)}
            onBack={() => setLastReviewedSkinPath(savedSkinPath)} />
        )}
        vosrControls={<VosrControls tools={imageTools} reviewing={reviewingVosr} devices={vosrDevices} />}
        vosrActions={reviewingVosr ? <VosrReviewActions tools={imageTools} /> : isVosr && (
          <>
            <SecondaryButton type="button" disabled={sourceLocked} onClick={() => void imageTools.openVosrResult()}>
              Open VOSR result
            </SecondaryButton>
            {resultPath && <SecondaryButton type="button" onClick={() => setVosrSetupPath("")}>Review result</SecondaryButton>}
          </>
        )}
        fileNameLocked={Boolean(savedSkinPath) || (reviewingVosr && !skinFlow) || reviewingGeneration || sourceLocked || imageTools.isRunningFlux2 || imageTools.isRunningCompressor}
        vosrStatus={isVosr && <VosrJobStatus tools={imageTools} ready={vosrReady} installing={vosrInstalling}
          setupMessage={vosrMessage} reviewing={reviewingVosr} progress={imageTools.vosrActivity?.progress ?? 0} onOpenSetup={onOpenVosrSetup} />}
        imagePath={imageTools.imagePath}
        isAnimatedGif={imageTools.isAnimatedGif}
        imageAction={imageTools.imageAction}
        imageOutputName={savedSkinPath ? fileName(savedSkinPath) : skinFlow ? imageTools.skinOutputName
          : visibleResultPath ? fileName(visibleResultPath) : generatedResult ? fileName(generatedResult.path) : imageTools.imageOutputName}
        compressorSettings={imageTools.compressorSettings}
        compressorStatus={imageTools.compressorStatus}
        compressorOutputPath={imageTools.compressorOutputPath}
        compressorSavedPath={imageTools.compressorSavedPath}
        compressorSizeSummary={imageTools.compressorSizeSummary}
        isRunningCompressor={imageTools.isRunningCompressor}
        isDitherReady={imageTools.isDitherReady}
        ditherSettings={imageTools.ditherSettings}
        ditherAspectRatio={imageTools.ditherAspectRatio}
        ditherAlgorithms={ditherAlgorithms}
        ditherAlgorithmHelp={ditherAlgorithmHelp}
        aspectRatios={aspectRatios}
        paletteSettings={imageTools.paletteSettings}
        hasPaletteResult={Boolean(imageTools.paletteResult)}
        flux2AspectRatio={imageTools.flux2AspectRatio}
        flux2Width={imageTools.flux2Width}
        flux2Height={imageTools.flux2Height}
        flux2Steps={imageTools.flux2Steps}
        flux2Guidance={imageTools.flux2Guidance}
        flux2Seed={imageTools.flux2Seed}
        flux2Device={imageTools.flux2Device}
        flux2CpuOffload={imageTools.flux2CpuOffload}
        generationStatus={generationStatus}
        generationResult={generatedResult && <GenerationSummary prompt={generatedResult.prompt} references={generatedResult.references} model="FLUX.2" />}
        devices={devices}
        preferredModelDevice={preferredModelDevice}
        onSetImageOutputName={skinFlow ? imageTools.setSkinOutputName : imageTools.setImageOutputName}
        onUpdateCompressorSettings={imageTools.updateCompressorSettings}
        onUpdateDitherSettings={imageTools.updateDitherSettings}
        onUpdateDitherWidth={imageTools.updateDitherWidth}
        onUpdateDitherAspectRatio={imageTools.updateDitherAspectRatio}
        onDownloadDitherPng={imageTools.downloadDitherPng}
        onPreviewCompressor={imageTools.previewCompressor}
        onSaveCompressorPreview={imageTools.saveCompressorPreview}
        onUpdatePaletteSettings={imageTools.updatePaletteSettings}
        onCopyPaletteCss={imageTools.copyPaletteCss}
        onDownloadPaletteCss={imageTools.downloadPaletteCss}
        onDownloadPaletteSheet={imageTools.downloadPaletteSheet}
        onSetFlux2AspectRatio={imageTools.setFlux2AspectRatio}
        onSetFlux2Width={imageTools.setFlux2Width}
        onSetFlux2Steps={imageTools.setFlux2Steps}
        onSetFlux2Guidance={imageTools.setFlux2Guidance}
        onSetFlux2Seed={imageTools.setFlux2Seed}
        onSetFlux2Device={imageTools.setFlux2Device}
        onSetFlux2CpuOffload={imageTools.setFlux2CpuOffload} />
      {generatedResult ? (
        <div className="media-workspace-main">
          <MediaSourceBar name={fileName(generatedResult.path)} path={generatedResult.path} metadata="PNG"
            actions={<SecondaryButton type="button" onClick={() => setGenerationSetupPath(generatedResult.path)}>Back to tool</SecondaryButton>} />
          <div className="generated-image-stage">
            {unavailablePreviewPath === generatedResult.path ? (
              <p role="status">Preview unavailable. Use Show in folder to open the saved image.</p>
            ) : (
              <img src={localAssetSrc(generatedResult.path)} alt="FLUX.2 generated image"
                onError={() => setUnavailablePreviewPath(generatedResult.path)} />
            )}
          </div>
        </div>
      ) : isGenerating ? (
        <div className="generation-stage">
          <GenerativePromptBox prompt={imageTools.flux2Prompt} isRunning={imageTools.isRunningFlux2}
            disabled={waitingForModel || !flux2Ready}
            modelPicker={<ModelPicker value="flux2" options={[{ value: "flux2", label: "FLUX.2" }]} disabled={imageTools.isRunningFlux2} />}
            attachments={{
              references: imageTools.flux2References,
              onChoose: imageTools.addFlux2References,
              onRemove: imageTools.removeFlux2Reference,
              onDrop: imageTools.handleFlux2ReferenceDrop,
              dropTarget: referenceDrop.dropTarget,
              dragging: referenceDrop.dragging,
              atLimit: atReferenceLimit,
              help: "Add up to four reference images.",
            }}
            onPromptChange={imageTools.setFlux2Prompt}
            onSubmit={imageTools.runFlux2}
            onCancel={imageTools.cancelFlux2} />
          <p className="sr-only" role="status">{imageTools.flux2Status}</p>
        </div>
      ) : (
        <div className="media-workspace-main">
          <MediaSourceBar intake={!hasSource && !reviewingVosr && !imageTools.imagePath ? "image" : undefined} ref={dropTarget} data-dragging={draggingSource}
            aria-label={reviewingVosr || savedSkinPath ? "Image result" : "Image file drop zone"}
            name={savedSkinPath ? fileName(savedSkinPath) : reviewingVosr ? fileName(resultPath) : imageTools.imageFileName || "No image loaded"}
            metadata={hasSource && imageTools.imageAction === "dither"
              ? `${sourceDetails}  |  Output ${imageTools.ditherSettings.outputWidth} × ${imageTools.ditherSettings.outputHeight}`
              : sourceDetails}
            path={(savedSkinPath || (reviewingVosr ? resultPath : imageTools.imagePath)) || undefined}
            onDragOver={event => {
              event.preventDefault();
              if (!event.dataTransfer.types.includes("Files")) return;
              event.dataTransfer.dropEffect = canDropSource ? "copy" : "none";
              setWebDraggingSource(canDropSource);
            }}
            onDragLeave={event => {
              if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setWebDraggingSource(false);
            }}
            onDrop={event => {
              event.preventDefault();
              setWebDraggingSource(false);
              if (canDropSource) void imageTools.handleImageDrop(event);
            }}
            actions={skinBusy ? null : reviewingVosr ? (
              <SecondaryButton type="button" disabled={sourceLocked} onClick={() => {
                imageTools.setSkinMaskEditing(false);
                if (skinFlow) imageTools.setVosrCompareDetail(false);
                else setVosrSetupPath(resultPath);
              }}>{skinFlow ? "Back to result" : "Back to tool"}</SecondaryButton>
            ) : <SecondaryButton type="button" disabled={sourceLocked} data-dragging={draggingSource}
              className="image-source-picker" title="Drop an image here or browse for a file"
              onClick={() => void imageTools.chooseInputImage()}>
              {hasSource ? <FolderOpen aria-hidden="true" /> : !isSkin && <Upload aria-hidden="true" />}
              {hasSource ? isSkin ? "Replace image" : "Replace file" : "Choose image"}
            </SecondaryButton>} />
          <div className="preview-stack image-preview-stack">
            {skinEditing ? mask.preview : (
              <ImagePreview
                imageAction={imageTools.imageAction}
                imageSrc={imageTools.imageSrc}
                gifFrames={imageTools.gifFrames}
                ditherGifFrames={imageTools.ditherGifFrames}
                isDitherReady={imageTools.isDitherReady}
                ditherFitMode={imageTools.ditherSettings.fitMode}
                ditherComparePreview={imageTools.ditherComparePreview}
                compressorComparePreview={imageTools.compressorSettings.compareOriginal}
                compressorOutputPath={imageTools.compressorOutputPath}
                onToggleDitherCompare={() => imageTools.setDitherComparePreview(value => !value)}
                ditherViewport={imageTools.ditherViewport}
                onSetDitherViewport={imageTools.setDitherViewport}
                vosrOutputPath={visibleResultPath}
                vosrBlendSource={imageTools.vosrBlendSource}
                vosrDetailPath={comparingVosrSkin ? imageTools.vosrDetailPath : ""}
                vosrStrength={imageTools.vosrStrength}
                skinStrength={imageTools.skinStrength}
                skinPhotoResult={isSkin ? imageTools.skinPhotoResult : ""}
                savedSkinPath={savedSkinPath}
                paletteResult={imageTools.paletteResult}
                paletteColorFormat={imageTools.paletteSettings.colorFormat}
                ditherCanvasRef={imageTools.ditherCanvasRef}
                ditherSourceCanvasRef={imageTools.ditherSourceCanvasRef}
                paletteCanvasRef={imageTools.paletteCanvasRef}
                paletteSourceCanvasRef={imageTools.paletteSourceCanvasRef} />
            )}
          </div>
        </div>
      )}
      <LogPanel lines={log} onRetryToolChecks={onRetryToolChecks} eta={eta} progress={jobProgress} step={jobStep} />
    </section>
  );
}
