import { useEffect, useState } from "react";
import { VosrControls, VosrJobStatus, VosrReviewActions } from "@/components/sidebars/vosr-controls";
import { SkinMaskEditor } from "@/components/previews/skin-mask-editor";
import { fileName, localAssetSrc } from "@/lib/media-utils";
import { ImagePreview } from "@/components/previews/image-preview";
import { GenerativePromptBox } from "@/components/generative-controls";
import { ImageSidebar } from "@/components/sidebars/image-sidebar";
import { LogPanel } from "@/components/log-panel";
import type { useImageTools } from "@/hooks/use-image-tools";
import type { RealEsrganDevice, VosrDevice } from "@/hooks/use-tool-state";
import type { aspectRatios, ditherAlgorithms } from "@/lib/app-options";
import { estimateImageEta } from "@/lib/eta";
import { MediaSourceBar } from "@/components/previews/media-source-bar";
import { SecondaryButton } from "@/components/app-controls";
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
  devices: RealEsrganDevice[];
  preferredModelDevice: string;
  log: string[];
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
  devices,
  preferredModelDevice,
  log,
  onRetryToolChecks,
  jobProgress,
  jobStep,
}: ImageWorkspaceProps) {
  const [vosrSetupPath, setVosrSetupPath] = useState("");
  const [resultInfo, setResultInfo] = useState<{ path: string; dimensions: string } | null>(null);
  const eta = estimateImageEta({
    imageAction: imageTools.imageAction,
    dimensions: imageTools.imageDimensions,
  });
  const isGenerating = imageTools.imageAction === "flux2";
  const isVosr = imageTools.imageAction === "vosr";
  const resultPath = isVosr ? imageTools.vosrOutputPath : "";
  const reviewingVosr = Boolean(resultPath && (vosrSetupPath !== resultPath || imageTools.skinMaskEditing));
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
    : hasSource
    ? [
      imageTools.imageDimensions && `${imageTools.imageDimensions.width} × ${imageTools.imageDimensions.height}`,
      sourceFormat,
    ].filter(Boolean).join(" · ")
    : "Drop an image here or browse for a file.";
  const sourceLocked = imageTools.isRunningVosr || imageTools.isEnhancingVosr || imageTools.isDetectingSkin;
  const { dropTarget, dragging } = useNativeMediaDrop(imageTools.loadDroppedImage, sourceLocked || isGenerating || reviewingVosr);

  return (
    <section className="workspace image-workspace">
      <ImageSidebar
        vosrControls={<VosrControls tools={imageTools} reviewing={reviewingVosr} devices={vosrDevices} />}
        vosrActions={reviewingVosr ? <VosrReviewActions tools={imageTools} /> : isVosr && (
          <>
            <SecondaryButton type="button" disabled={sourceLocked} onClick={() => void imageTools.openVosrResult()}>
              Open VOSR result
            </SecondaryButton>
            {resultPath && <SecondaryButton type="button" onClick={() => setVosrSetupPath("")}>Review result</SecondaryButton>}
          </>
        )}
        hideOutputName={reviewingVosr}
        vosrStatus={isVosr && <VosrJobStatus tools={imageTools} ready={vosrReady} installing={vosrInstalling}
          setupMessage={vosrMessage} reviewing={reviewingVosr} progress={jobProgress} onOpenSetup={onOpenVosrSetup} />}
        imagePath={imageTools.imagePath}
        isAnimatedGif={imageTools.isAnimatedGif}
        imageAction={imageTools.imageAction}
        imageOutputName={imageTools.imageOutputName}
        imageMeta={imageTools.imageMeta}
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
        flux2AspectOrientation={imageTools.flux2AspectOrientation}
        flux2AspectRatio={imageTools.flux2AspectRatio}
        flux2Width={imageTools.flux2Width}
        flux2Height={imageTools.flux2Height}
        flux2Steps={imageTools.flux2Steps}
        flux2Guidance={imageTools.flux2Guidance}
        flux2Seed={imageTools.flux2Seed}
        flux2Device={imageTools.flux2Device}
        flux2CpuOffload={imageTools.flux2CpuOffload}
        flux2References={imageTools.flux2References}
        isRunningFlux2={imageTools.isRunningFlux2}
        flux2Status={imageTools.flux2Status}
        devices={devices}
        preferredModelDevice={preferredModelDevice}
        onDrop={imageTools.handleFlux2ReferenceDrop}
        onChooseInputImage={imageTools.addFlux2References}
        onSetImageOutputName={imageTools.setImageOutputName}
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
        onSetFlux2AspectOrientation={imageTools.setFlux2AspectOrientation}
        onSetFlux2AspectRatio={imageTools.setFlux2AspectRatio}
        onSetFlux2Width={imageTools.setFlux2Width}
        onSetFlux2Steps={imageTools.setFlux2Steps}
        onSetFlux2Guidance={imageTools.setFlux2Guidance}
        onSetFlux2Seed={imageTools.setFlux2Seed}
        onSetFlux2Device={imageTools.setFlux2Device}
        onSetFlux2CpuOffload={imageTools.setFlux2CpuOffload}
        onRemoveFlux2Reference={imageTools.removeFlux2Reference} />
      <div className={isGenerating ? "media-workspace-main is-generating" : "media-workspace-main"}>
        {!isGenerating && (
          <MediaSourceBar ref={dropTarget} data-dragging={dragging}
            aria-label={reviewingVosr ? "Image result" : "Image file drop zone"}
            name={reviewingVosr ? fileName(resultPath) : imageTools.imageFileName || "No image loaded"}
            metadata={sourceDetails} path={(reviewingVosr ? resultPath : imageTools.imagePath) || undefined}
            onDragOver={event => event.preventDefault()} onDrop={event => {
              event.preventDefault();
              if (!sourceLocked && !reviewingVosr) void imageTools.handleImageDrop(event);
            }}
            actions={reviewingVosr ? (
              <SecondaryButton type="button" disabled={sourceLocked} onClick={() => {
                imageTools.setSkinMaskEditing(false);
                setVosrSetupPath(resultPath);
              }}>Back to tool</SecondaryButton>
            ) : <SecondaryButton type="button" disabled={sourceLocked} onClick={() => void imageTools.chooseInputImage()}>
              {hasSource ? <FolderOpen aria-hidden="true" /> : <Upload aria-hidden="true" />}
              {hasSource ? "Replace file" : "Browse image"}
            </SecondaryButton>} />
        )}
        <div className="preview-stack image-preview-stack">
          {imageTools.imageAction === "vosr" && imageTools.skinMaskEditing ? (
            <SkinMaskEditor key={imageTools.vosrOutputPath}
              src={localAssetSrc(imageTools.vosrOutputPath)}
              autoMask={imageTools.detectedSkinMask}
              mode={imageTools.skinDetectionMode}
              onModeChange={imageTools.setSkinDetectionMode}
              crop={imageTools.skinCrop}
              onCropChange={imageTools.setSkinCrop}
              coverage={imageTools.skinMaskCoverage}
              onCoverageChange={imageTools.setSkinMaskCoverage}
              strokes={imageTools.skinStrokes}
              onDetect={imageTools.detectSkinMask}
              onClear={imageTools.clearSkinMask}
              onStrokesChange={imageTools.setSkinStrokes}
              onApply={imageTools.enhanceVosrSkin}
              onClose={() => imageTools.setSkinMaskEditing(false)}
              detecting={imageTools.isDetectingSkin}
              busy={imageTools.isEnhancingVosr || imageTools.isDetectingSkin} />
          ) : (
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
              vosrDetailPath={reviewingVosr && imageTools.vosrCompareDetail ? imageTools.vosrDetailPath : ""}
              vosrStrength={imageTools.vosrStrength}
              skinStrength={imageTools.skinStrength}
              flux2OutputPath={imageTools.flux2OutputPath}
              paletteResult={imageTools.paletteResult}
              paletteColorFormat={imageTools.paletteSettings.colorFormat}
              ditherCanvasRef={imageTools.ditherCanvasRef}
              ditherSourceCanvasRef={imageTools.ditherSourceCanvasRef}
              paletteCanvasRef={imageTools.paletteCanvasRef}
              paletteSourceCanvasRef={imageTools.paletteSourceCanvasRef} />
          )}
          {imageTools.imageAction === "flux2" && (
            <GenerativePromptBox
              prompt={imageTools.flux2Prompt}
              isRunning={imageTools.isRunningFlux2}
              onPromptChange={imageTools.setFlux2Prompt}
              onSubmit={imageTools.runFlux2}
              onCancel={imageTools.cancelFlux2} />
          )}
        </div>
      </div>
      <LogPanel lines={log} onRetryToolChecks={onRetryToolChecks} eta={eta} progress={jobProgress} step={jobStep} />
    </section>
  );
}
