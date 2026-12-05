import { useState, type CSSProperties } from "react";
import { CompareDivider } from "@/components/previews/compare-divider";
import { RangeControl } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { useModelCompareInteraction } from "@/hooks/use-model-compare-interaction";

type ImageComparePreviewProps = {
  beforeSrc: string;
  afterSrc: string;
  beforeLabel?: string;
  afterLabel?: string;
  afterOpacity?: number;
  crossfade?: boolean;
  className?: string;
  stageLabels?: boolean;
  zoomable?: boolean;
  onExitCompare?: () => void;
};

export function ImageComparePreview({
  beforeSrc,
  afterSrc,
  beforeLabel = "Original",
  afterLabel = "Edited",
  afterOpacity = 1,
  crossfade = false,
  className = "",
  stageLabels = false,
  zoomable = !stageLabels,
  onExitCompare,
}: ImageComparePreviewProps) {
  const [failedAfterSrc, setFailedAfterSrc] = useState<string | null>(null);
  const [aspectRatio, setAspectRatio] = useState(1);
  const {
    compareViewRef,
    compareSplit,
    compareZoom,
    compareTransform,
    compareDragMode,
    setCompareSplit,
    setCompareZoom,
    setComparePan,
    startCompareInteraction,
    updateCompareInteraction,
    stopCompareInteraction,
    scrollCompare,
  } = useModelCompareInteraction(stageLabels && zoomable);
  const canPan = zoomable && (!stageLabels || compareZoom > 1);

  const labels = <>
    <span className="compare-label compare-label-left">{beforeLabel}</span>
    <span className="compare-label compare-label-right">{afterLabel}</span>
  </>;
  return (
    <div className={`image-compare-wrap${stageLabels ? " image-compare-stage-labels" : ""}`}
      style={{ "--compare-aspect": aspectRatio } as CSSProperties}>
      <div
        ref={compareViewRef}
        className={`compare-view image-compare-preview ${className} ${compareDragMode === "pan" ? "is-panning" : ""}`}
        data-can-pan={canPan || undefined}
        onPointerDown={event => startCompareInteraction(event, !canPan)}
        onPointerMove={updateCompareInteraction}
        onPointerUp={stopCompareInteraction}
        onPointerCancel={stopCompareInteraction}
        onWheel={zoomable ? scrollCompare : undefined}
      >
        <div className="compare-underlay" style={{ clipPath: crossfade ? `inset(0 ${100 - compareSplit}% 0 0)` : undefined }}>
          <img className="compare-image compare-base" src={beforeSrc} alt={beforeLabel} draggable={false}
            onLoad={event => {
              const { naturalWidth, naturalHeight } = event.currentTarget;
              if (naturalHeight > 0) setAspectRatio(naturalWidth / naturalHeight);
            }}
            onDragStart={(event) => event.preventDefault()} style={{ transform: compareTransform }} />
        </div>
        <div className="compare-overlay" style={{ clipPath: `inset(0 0 0 ${compareSplit}%)`, isolation: crossfade ? "isolate" : undefined }}>
          {crossfade && <img className="compare-image" src={beforeSrc} alt="" draggable={false}
            style={{ transform: compareTransform, opacity: 1 - afterOpacity }} />}
          <img className="compare-image" src={afterSrc} alt={afterLabel} draggable={false}
            onError={() => setFailedAfterSrc(afterSrc)}
            onLoad={() => setFailedAfterSrc(current => current === afterSrc ? null : current)}
            onDragStart={(event) => event.preventDefault()} style={{ transform: compareTransform, opacity: afterOpacity, mixBlendMode: crossfade ? "plus-lighter" : undefined }} />
        </div>
        {failedAfterSrc === afterSrc && (
          <p className="compare-right-empty" role="alert">The result preview could not be loaded. Your saved image is still available.</p>
        )}
        <CompareDivider split={compareSplit} onChange={setCompareSplit} beforeLabel={beforeLabel} />
        {!stageLabels && labels}
      </div>
      {stageLabels && labels}
      {zoomable && <div className="image-preview-controls image-comparison-controls" role="group" aria-label="Comparison controls">
        <RangeControl label="Comparison zoom" help="Magnifies both images together so the divider compares the same area." min={100} max={1000} step={1} value={Math.round(compareZoom * 100)}
          displayValue={`${Math.round(compareZoom * 100)}%`} onChange={value => {
            const zoom = Number(value) / 100;
            setCompareZoom(zoom);
            if (zoom === 1) setComparePan({ x: 0, y: 0 });
          }} />
        {onExitCompare && <Button type="button" variant="ghost" onClick={onExitCompare}>Show result</Button>}
      </div>}
    </div>
  );
}
