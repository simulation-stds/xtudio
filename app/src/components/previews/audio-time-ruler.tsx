import type { CSSProperties, PointerEventHandler } from "react";
import { formatTimecode } from "@/lib/media-utils";

export function AudioTimeRuler({ start, end, hoverTime, currentTime, onSeek, onPointerMove, onPointerLeave, onPointerDown }: {
  start: number;
  end: number;
  hoverTime: number | null;
  currentTime: number;
  onSeek: (seconds: number) => void;
  onPointerMove: PointerEventHandler<HTMLDivElement>;
  onPointerLeave: PointerEventHandler<HTMLDivElement>;
  onPointerDown: PointerEventHandler<HTMLDivElement>;
}) {
  const span = end - start;
  const clampedTime = Math.min(end, Math.max(start, currentTime));
  const currentPercent = span > 0 ? 100 * (clampedTime - start) / span : 0;
  const hoverPercent = hoverTime === null || span <= 0
    ? null
    : 100 * Math.max(0, Math.min(1, (hoverTime - start) / span));

  return (
    <div className="timeline-ruler" role={span > 0 ? "slider" : undefined} tabIndex={span > 0 ? 0 : undefined}
      aria-label="Audio playback position" aria-valuemin={start} aria-valuemax={end} aria-valuenow={clampedTime}
      aria-valuetext={formatTimecode(clampedTime)}
      onKeyDown={event => {
        const step = event.shiftKey ? 1 : 0.1;
        const positions: Record<string, number> = {
          Home: start, End: end, ArrowLeft: clampedTime - step, ArrowRight: clampedTime + step,
          ArrowDown: clampedTime - step, ArrowUp: clampedTime + step,
        };
        const next = positions[event.key];
        if (typeof next !== "number" || span <= 0) return;
        event.preventDefault();
        onSeek(Math.min(end, Math.max(start, next)));
      }}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave} onPointerDown={onPointerDown}>
      {[0, 1, 2, 3, 4].map((tick) => (
        <span key={tick}>{formatTimecode(start + span * tick / 4)}</span>
      ))}
      {span > 0 && (
        <div className="audio-ruler-current" aria-hidden="true"
          style={{ "--current-position": `${currentPercent}%` } as CSSProperties}>
          {formatTimecode(clampedTime)}
        </div>
      )}
      {hoverPercent !== null && (
        <div className="timeline-hover" style={{ "--hover-position": `${hoverPercent}%` } as CSSProperties}>
          {formatTimecode(hoverTime ?? 0)}
        </div>
      )}
    </div>
  );
}
