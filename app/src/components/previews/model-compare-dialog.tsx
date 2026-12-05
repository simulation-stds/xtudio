import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { FieldLabel, HelpIcon, IconButton, SecondaryButton, SelectControl } from "@/components/app-controls";
import { CompareDivider } from "@/components/previews/compare-divider";
import { SidebarAlert } from "@/components/sidebar-alert";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { useModelCompare } from "@/hooks/use-model-compare";
import { useModelCompareInteraction } from "@/hooks/use-model-compare-interaction";
import { installModelCatalog } from "@/lib/app-options";
import { formatTime, formatTimecode } from "@/lib/media-utils";

type ModelPreview = {
  model: string;
  scale: string;
  dataUrl?: string;
  data_url?: string;
};

type ModelCompareDialogProps = {
  modelCompare: ReturnType<typeof useModelCompare>;
  imageSource: (item: ModelPreview) => string;
};

type Size = { width: number; height: number };

function modelLabel(preview: ModelPreview) {
  return installModelCatalog.realesrgan.find(model => model.name === preview.model)?.label ?? preview.model;
}

function useComparisonProgress({ isCompareOpen, isComparingModels, activity, comparisonWork, comparisonStartedAt }: ReturnType<typeof useModelCompare>, sourceSize: Size | null) {
  const [display, setDisplay] = useState({ elapsed: 0, percent: 0 });
  const reported = activity?.progress ?? 0;
  const cancelling = activity?.cancelling ?? false;
  // Use the time estimate only to keep the bar moving between tile reports.
  // Actual output takes precedence, and only the complete batch can reach 100%.
  const pixels = sourceSize ? sourceSize.width * sourceSize.height : 0;
  const estimatedMs = comparisonWork > 0 && pixels > 0
    ? 200 + comparisonWork * (400 + 850 * pixels / 1_000_000)
    : 0;

  useEffect(() => {
    if (!isCompareOpen || !isComparingModels) return;
    function update() {
      const elapsed = Math.max(0, performance.now() - comparisonStartedAt);
      const estimated = estimatedMs > 0 ? 98 * -Math.expm1(-elapsed / estimatedMs) : 0;
      const target = Math.min(98, Math.max(reported, estimated));
      setDisplay(previous => ({
        elapsed,
        percent: previous.percent + (cancelling ? 0 : Math.max(0, target - previous.percent) * 0.35),
      }));
    }
    update();
    const timer = window.setInterval(update, 100);
    return () => window.clearInterval(timer);
  }, [isCompareOpen, isComparingModels, reported, cancelling, comparisonStartedAt, estimatedMs]);

  return display;
}

export function ModelCompareDialog({ modelCompare, imageSource }: ModelCompareDialogProps) {
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<Size | null>(null);
  const [sourceSize, setSourceSize] = useState<Size | null>(null);
  const cancelled = /\bcancell?ed\b/i.test(modelCompare.compareError);
  const selected = modelCompare.selectedComparePreview;
  const fit = viewport && sourceSize
    ? Math.min(viewport.width / sourceSize.width, viewport.height / sourceSize.height, 1 / window.devicePixelRatio)
    : 0;
  // Match a source pixel to a physical display pixel, including HiDPI displays.
  const nativeZoom = fit > 0 ? 1 / (fit * window.devicePixelRatio) : 1;
  const maxZoom = Math.max(10, Math.ceil(nativeZoom * Math.max(1, ...modelCompare.modelPreviews.map(preview => Number(preview.scale) || 1))));
  const fittedSize = sourceSize ? { width: sourceSize.width * fit, height: sourceSize.height * fit } : undefined;
  const comparison = useModelCompareInteraction(true, fittedSize, maxZoom);
  const { compareViewRef, compareZoom, comparePan, setCompareZoom, setComparePan } = comparison;
  const latestZoom = useRef(compareZoom);

  const zoomFromCenter = useCallback((requestedZoom: number) => {
    const nextZoom = Math.max(1, Math.min(maxZoom, requestedZoom));
    if (nextZoom === latestZoom.current) return;
    latestZoom.current = nextZoom;
    setCompareZoom(nextZoom);
    setComparePan({ x: 0, y: 0 });
  }, [maxZoom, setCompareZoom, setComparePan]);

  const attachStage = useCallback((view: HTMLDivElement | null) => {
    compareViewRef.current = view;
    setStage(view);
  }, [compareViewRef]);

  useLayoutEffect(() => {
    if (!stage) return;
    const measure = () => setViewport({ width: stage.clientWidth, height: stage.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    measure();
    return () => observer.disconnect();
  }, [stage]);

  const hasImages = Boolean(modelCompare.compareOriginal && sourceSize && fit);
  const hasComparison = hasImages && Boolean(selected);
  const isLoading = modelCompare.isComparingModels;
  const progress = useComparisonProgress(modelCompare, sourceSize);
  const displayPercent = Math.floor(progress.percent);
  const previewBlur = isLoading ? 20 * Math.pow(1 - progress.percent / 100, 1.35) : 0;

  useLayoutEffect(() => {
    if (!stage || !hasComparison || isLoading) return;
    const zoomWithWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      const step = event.deltaY < 0 ? 0.2 : -0.2;
      zoomFromCenter(Math.round((latestZoom.current + step) * 100) / 100);
    };
    stage.addEventListener("wheel", zoomWithWheel, { passive: false });
    return () => stage.removeEventListener("wheel", zoomWithWheel);
  }, [stage, hasComparison, isLoading, zoomFromCenter]);

  const width = (fittedSize?.width ?? 0) * compareZoom;
  const height = (fittedSize?.height ?? 0) * compareZoom;
  // Size the actual images at the requested zoom so the browser samples the PNG
  // at that size. The original and result share exactly the same display box.
  const imageBox = {
    width, height,
    left: ((viewport?.width ?? 0) - width) / 2 + comparePan.x,
    top: ((viewport?.height ?? 0) - height) / 2 + comparePan.y,
  };

  return (
    <Dialog open={modelCompare.isCompareOpen} onOpenChange={modelCompare.setIsCompareOpen}>
      <DialogContent className="compare-modal" showCloseButton={false}>
        <header className="model-compare-heading">
          <DialogTitle>Compare upscale models</DialogTitle>
          <DialogDescription>Frame {formatTimecode(modelCompare.compareFrameTime)}</DialogDescription>
          <DialogClose asChild>
            <IconButton type="button" aria-label="Close comparison" title="Close comparison"><X className="app-icon" /></IconButton>
          </DialogClose>
        </header>
        <div className="model-compare-toolbar">
          <label className="model-compare-picker">
            <FieldLabel help="Compare this model’s preview against the original at the same video frame.">Preview model</FieldLabel>
            <SelectControl value={modelCompare.selectedCompareModel} onChange={modelCompare.setSelectedCompareModel}
              disabled={!modelCompare.modelPreviews.length}
              options={modelCompare.modelPreviews.length
                ? modelCompare.modelPreviews.map(preview => ({ value: preview.model, label: (modelCompare.includesFlash && preview.model !== "FlashVSR" ? "Real-ESRGAN · " : "") + modelLabel(preview) })).concat(modelCompare.unavailable.map(item => ({
                    value: item.model, label: `${item.model} · ${item.reason}`, disabled: true,
                  })))
                : [{ value: "", label: "Choose model" }]} />
          </label>
          <div className="model-compare-zoom" role="group" aria-label="Preview zoom">
            <HelpIcon text="Increase magnification from fit, or select 1:1 to inspect pixels at their original size." />
            <input type="range" aria-label="Zoom from fit" min={100} max={maxZoom * 100} step={1}
              value={Math.round(compareZoom * 100)} aria-valuetext={`${Math.round(compareZoom * 100)}% of fit`}
              disabled={!hasComparison || isLoading}
              onChange={event => zoomFromCenter(Number(event.currentTarget.value) / 100)} />
            <code>{Math.round(compareZoom * 100)}%</code>
            <SecondaryButton type="button" disabled={!hasComparison || isLoading || nativeZoom <= 1}
              aria-label="Show original at one image pixel per display pixel" title="Show original at native pixel size"
              onClick={() => zoomFromCenter(nativeZoom)}>1:1</SecondaryButton>
          </div>
        </div>
        <div ref={attachStage}
          className={`compare-view model-compare-view ${comparison.compareDragMode === "pan" ? "is-panning" : ""}`}
          aria-busy={isLoading}
          onPointerDown={hasComparison && !isLoading ? event => comparison.startCompareInteraction(event, compareZoom <= 1) : undefined}
          onPointerMove={comparison.updateCompareInteraction} onPointerUp={comparison.stopCompareInteraction}
          onPointerCancel={comparison.stopCompareInteraction}>
          {modelCompare.compareOriginal && <img className="compare-image model-compare-original" src={modelCompare.compareOriginal}
            alt="Original frame" draggable={false} style={{ ...imageBox, filter: previewBlur > 0 ? `blur(${previewBlur}px)` : "none" }} onLoad={event => {
              const { naturalWidth, naturalHeight } = event.currentTarget;
              if (naturalWidth && naturalHeight) setSourceSize({ width: naturalWidth, height: naturalHeight });
            }} />}
          {hasImages && <span className="compare-label compare-label-left">Original</span>}
          {selected && hasImages && <>
            <div className="compare-overlay" style={{ clipPath: `inset(0 0 0 ${comparison.compareSplit}%)` }}>
              <img className="compare-image" src={imageSource(selected)} alt={`${modelLabel(selected)} preview`} draggable={false} style={imageBox} />
            </div>
            <CompareDivider split={comparison.compareSplit} onChange={comparison.setCompareSplit} />
            <span className="compare-label compare-label-right">{modelLabel(selected)}{selected.scale && ` · ${selected.scale}×`}</span>
          </>}
          {isLoading && <div className="model-compare-loading">
            <div className="model-compare-progress">
              <div className="model-compare-progress-heading">
                <span id="model-compare-progress-label">{hasImages ? "Generating model previews" : "Extracting original frame"}</span>
                <code>{formatTime(progress.elapsed / 1000).split(".")[0]} elapsed{displayPercent > 0 ? ` · ${displayPercent}%` : ""}</code>
              </div>
              <progress max={100} value={progress.percent > 0 ? progress.percent : undefined}
                aria-labelledby="model-compare-progress-label" aria-valuetext={displayPercent > 0 ? `${displayPercent}% estimated batch progress` : undefined} />
            </div>
            <SecondaryButton type="button" disabled={!modelCompare.activity || modelCompare.activity.cancelling}
              onClick={modelCompare.cancel}>{modelCompare.activity?.cancelling ? "Cancelling…" : "Cancel comparison"}</SecondaryButton>
          </div>}
          {modelCompare.compareError && <div className="model-compare-state" data-has-original={hasImages}>
            <SidebarAlert severity={cancelled ? "cancelled" : "failure"}
              title={cancelled ? "Comparison cancelled" : "Couldn’t generate model previews"}
              actions={<SecondaryButton type="button" onClick={modelCompare.retryComparison}>Retry</SecondaryButton>}>
              <p>{modelCompare.compareError}</p>
            </SidebarAlert>
          </div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
