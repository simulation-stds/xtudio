import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import { CompareDivider } from "@/components/previews/compare-divider";
import { useModelCompareInteraction } from "@/hooks/use-model-compare-interaction";
import { attachVideoComparison } from "@/lib/video-comparison";
import { localAssetSrc } from "@/lib/media-utils";

export function VideoResultCompare({ sourcePath, sourceStart, resultRef, resultSrc, sourceFps = 30, beforeLabel = "Original", afterLabel = "Upscaled", view = "split" }: {
  sourcePath: string;
  sourceFps?: number;
  beforeLabel?: string;
  afterLabel?: string;
  view?: "split" | "before" | "after";
  sourceStart: number;
  resultRef: RefObject<HTMLVideoElement | null>;
  resultSrc: string;
}) {
  const sourceRef = useRef<HTMLVideoElement>(null);
  const [sourceSrc, setSourceSrc] = useState("");
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const split = useModelCompareInteraction();
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const view = split.compareViewRef.current;
    if (!view) return;
    const measure = () => setViewport({ width: view.clientWidth, height: view.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    measure();
    return () => observer.disconnect();
  }, [split.compareViewRef]);

  useEffect(() => {
    let active = true;
    setSourceSrc(""); setReady(false); setLoadError(false);
    invoke<string | null>("video_preview_url", { path: sourcePath }).then(url => {
      if (active) setSourceSrc(url ?? localAssetSrc(sourcePath));
    }).catch(() => {
      if (active) setLoadError(true);
    });
    return () => { active = false; };
  }, [sourcePath]);

  useEffect(() => {
    const source = sourceRef.current;
    const result = resultRef.current;
    if (!source || !result || !resultSrc || !sourceSrc) return;

    return attachVideoComparison(result, source, { sourceStart, sourceFps });

  }, [resultRef, resultSrc, sourceSrc, sourceStart, sourceFps]);

  const visibleSplit = view === "before" ? 100 : view === "after" ? 0 : split.compareSplit;
  return (
    <div ref={split.compareViewRef} className="video-result-compare" aria-label={`Compare ${beforeLabel} and ${afterLabel}`}
      onPointerDown={ready && view === "split" ? event => split.startCompareInteraction(event, true) : undefined} onPointerMove={split.updateCompareInteraction}
      onPointerUp={split.stopCompareInteraction} onPointerCancel={split.stopCompareInteraction}>
      {sourceSrc && (
        <div className="video-result-original" style={{ visibility: ready ? "visible" : "hidden", width: `${visibleSplit}%` }}>
          <video ref={sourceRef} style={{ width: viewport.width, height: viewport.height }} src={sourceSrc} muted playsInline preload="auto" aria-hidden="true"
            onCanPlay={() => setReady(true)} onError={() => { setReady(false); setLoadError(true); }} />
        </div>
      )}
      {ready && <>
        {view === "split" && <CompareDivider split={split.compareSplit} onChange={split.setCompareSplit} beforeLabel={beforeLabel} />}
        {view !== "after" && <span className="compare-label compare-label-left">{beforeLabel}</span>}
        {view !== "before" && <span className="compare-label compare-label-right">{afterLabel}</span>}
      </>}
      {!ready && <p className="video-comparison-status" role={loadError ? "alert" : "status"}>
        {loadError ? "Could not load the original for comparison." : "Loading original…"}
      </p>}
    </div>
  );
}
