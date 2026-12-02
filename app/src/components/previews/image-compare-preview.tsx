import { useState, type CSSProperties } from "react";
import { CompareDivider } from "@/components/previews/compare-divider";
import { Button } from "@/components/ui/button";
import { useModelCompareInteraction } from "@/hooks/use-model-compare-interaction";
import { ZoomIn, ZoomOut } from "lucide-react";

type ImageComparePreviewProps = {
  beforeSrc: string;
  afterSrc: string;
  beforeLabel?: string;
  afterLabel?: string;
  afterOpacity?: number;
  crossfade?: boolean;
  className?: string;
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
    resetCompareInteraction,
    startCompareInteraction,
    updateCompareInteraction,
    stopCompareInteraction,
    scrollCompare,
  } = useModelCompareInteraction();

  return (
    <div className="image-compare-wrap" style={{ "--compare-aspect": aspectRatio } as CSSProperties}>
      <div
        ref={compareViewRef}
        className={`compare-view image-compare-preview ${className} ${compareDragMode === "pan" ? "is-panning" : ""}`}
        onPointerDown={startCompareInteraction}
        onPointerMove={updateCompareInteraction}
        onPointerUp={stopCompareInteraction}
        onPointerCancel={stopCompareInteraction}
        onWheel={scrollCompare}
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
        <span className="compare-label compare-label-left">{beforeLabel}</span>
        <span className="compare-label compare-label-right">{afterLabel}</span>
      </div>
      <div className="image-preview-controls" role="group" aria-label="Comparison controls">
        <Button type="button" variant="ghost" title="Zoom out" aria-label="Zoom out"
          disabled={compareZoom <= 1} onClick={() => setCompareZoom(value => Math.max(1, value - 0.25))}>
          <ZoomOut aria-hidden="true" />
        </Button>
        <Button type="button" variant="ghost" title="Reset zoom and split" onClick={resetCompareInteraction}>
          <code>{Math.round(compareZoom * 100)}%</code>
        </Button>
        <Button type="button" variant="ghost" title="Zoom in" aria-label="Zoom in"
          disabled={compareZoom >= 10} onClick={() => setCompareZoom(value => Math.min(10, value + 0.25))}>
          <ZoomIn aria-hidden="true" />
        </Button>
        {onExitCompare && <Button type="button" variant="ghost" onClick={onExitCompare}>Show result</Button>}
      </div>
    </div>
  );
}
