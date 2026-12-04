import { useEffect, useRef, useState, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import { CompareDivider } from "@/components/previews/compare-divider";
import { useModelCompareInteraction } from "@/hooks/use-model-compare-interaction";
import { localAssetSrc } from "@/lib/media-utils";

export function VideoResultCompare({ sourcePath, sourceStart, resultRef, resultSrc }: {
  sourcePath: string;
  sourceStart: number;
  resultRef: RefObject<HTMLVideoElement | null>;
  resultSrc: string;
}) {
  const sourceRef = useRef<HTMLVideoElement>(null);
  const [sourceSrc, setSourceSrc] = useState("");
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const split = useModelCompareInteraction();

  useEffect(() => {
    let active = true;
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

    function sync(force = false) {
      if (!source || !result || source.readyState < 1) return;
      const time = Math.max(0, Math.min(source.duration, sourceStart + result.currentTime));
      if (force || Math.abs(source.currentTime - time) > 0.1) source.currentTime = time;
      source.playbackRate = result.playbackRate;
      if (result.paused || result.seeking || result.ended || result.readyState < 3) source.pause();
      else if (source.paused) void source.play().catch(() => {});
    }

    const follow = () => sync();
    const align = () => sync(true);
    const continuousEvents = ["timeupdate", "play", "playing", "pause", "waiting", "seeking", "ended", "ratechange"];
    for (const event of continuousEvents) result.addEventListener(event, follow);
    result.addEventListener("seeked", align);
    source.addEventListener("loadedmetadata", align);
    align();

    return () => {
      for (const event of continuousEvents) result.removeEventListener(event, follow);
      result.removeEventListener("seeked", align);
      source.removeEventListener("loadedmetadata", align);
      source.pause();
    };
  }, [resultRef, resultSrc, sourceSrc, sourceStart]);

  return (
    <div ref={split.compareViewRef} className="video-result-compare" aria-label="Compare original and upscaled video"
      onPointerDown={ready ? event => split.startCompareInteraction(event, true) : undefined} onPointerMove={split.updateCompareInteraction}
      onPointerUp={split.stopCompareInteraction} onPointerCancel={split.stopCompareInteraction}>
      {sourceSrc && (
        <div className="video-result-original" style={{ visibility: ready ? "visible" : "hidden", clipPath: `inset(0 ${100 - split.compareSplit}% 0 0)` }}>
          <video ref={sourceRef} src={sourceSrc} muted playsInline preload="auto" aria-hidden="true"
            onCanPlay={() => setReady(true)} onError={() => { setReady(false); setLoadError(true); }} />
        </div>
      )}
      {ready && <>
        <CompareDivider split={split.compareSplit} onChange={split.setCompareSplit} />
        <span className="compare-label compare-label-left">Original</span>
        <span className="compare-label compare-label-right">Upscaled</span>
      </>}
      {!ready && <p className="video-comparison-status" role={loadError ? "alert" : "status"}>
        {loadError ? "Could not load the original for comparison." : "Loading original…"}
      </p>}
    </div>
  );
}
