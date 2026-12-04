import type { CSSProperties, KeyboardEvent, PointerEvent, PointerEventHandler, RefObject } from "react";

type Thumbnail = {
  time: number;
  data_url?: string;
  dataUrl?: string;
};

export function VideoTimeline({
  timelineRef,
  thumbnailGridRef,
  duration,
  currentTime,
  fps,
  loading,
  visibleStart,
  visibleDuration,
  visibleEnd,
  hoverPercent,
  timelineHoverTime,
  currentPercent,
  trimStartPercent,
  trimEndPercent,
  thumbnails,
  waveformUrl,
  showTrim,
  onUpdateTimelineHover,
  onClearTimelineHover,
  onScrubTimeline,
  onSeek,
  onStartTrimDrag,
  onUpdateTrimDrag,
  onStopTrimDrag,
  formatTime,
  imageSource,
}: {
  timelineRef: RefObject<HTMLDivElement | null>;
  thumbnailGridRef: RefObject<HTMLDivElement | null>;
  duration: number;
  currentTime: number;
  fps: number;
  loading: boolean;
  visibleStart: number;
  visibleDuration: number;
  visibleEnd: number;
  hoverPercent: number | null;
  timelineHoverTime: number | null;
  currentPercent: number;
  trimStartPercent: number;
  trimEndPercent: number;
  thumbnails: Thumbnail[];
  waveformUrl: string | null;
  showTrim: boolean;
  onUpdateTimelineHover: PointerEventHandler<HTMLDivElement>;
  onClearTimelineHover: () => void;
  onScrubTimeline: PointerEventHandler<HTMLDivElement>;
  onSeek: (seconds: number) => void;
  onStartTrimDrag: (kind: "start" | "end", event: PointerEvent<HTMLButtonElement>) => void;
  onUpdateTrimDrag: PointerEventHandler<HTMLButtonElement>;
  onStopTrimDrag: PointerEventHandler<HTMLButtonElement>;
  formatTime: (seconds: number) => string;
  imageSource: (item: Thumbnail) => string;
}) {
  const ready = duration > 0;
  const clampedTime = Math.min(visibleEnd, Math.max(visibleStart, currentTime));

  function seekWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (!ready) return;
    const step = event.shiftKey ? 1 : 1 / fps;
    const targets: Record<string, number> = {
      Home: visibleStart,
      End: visibleEnd,
      ArrowLeft: clampedTime - step,
      ArrowRight: clampedTime + step,
      ArrowDown: clampedTime - step,
      ArrowUp: clampedTime + step,
    };
    const target = targets[event.key];
    if (typeof target !== "number") return;
    event.preventDefault();
    onSeek(Math.max(visibleStart, Math.min(visibleEnd, target)));
  }

  return (
    <div className="timeline video-timeline">
      <div className="timeline-ruler" role={ready ? "slider" : undefined} tabIndex={ready ? 0 : undefined}
        aria-label={ready ? "Video playback position" : undefined}
        aria-valuemin={ready ? visibleStart : undefined} aria-valuemax={ready ? visibleEnd : undefined}
        aria-valuenow={ready ? clampedTime : undefined} aria-valuetext={ready ? formatTime(clampedTime) : undefined}
        onKeyDown={seekWithKeyboard} onPointerMove={onUpdateTimelineHover}
        onPointerLeave={onClearTimelineHover} onPointerDown={onScrubTimeline}>
        {[0, 25, 50, 75, 100].map(position => (
          <span key={position} className="video-tick" style={{ "--time-position": `${position}%` } as CSSProperties}>
            {formatTime(visibleStart + visibleDuration * position / 100)}
          </span>
        ))}
        {ready && <span className="video-current-time" style={{ "--time-position": `${currentPercent}%` } as CSSProperties}>
          {formatTime(currentTime)}
        </span>}
        {hoverPercent !== null && (
          <div
            className="timeline-hover"
            style={{ "--hover-position": `${hoverPercent}%` } as CSSProperties}
          >
            {formatTime(timelineHoverTime ?? 0)}
          </div>
        )}
      </div>
      <div ref={timelineRef} className="thumbnail-strip" onPointerMove={onUpdateTimelineHover} onPointerLeave={onClearTimelineHover} onPointerDown={onScrubTimeline}>
        {ready && (
          <>
            <div className="playhead" style={{ "--time-position": `${currentPercent}%` } as CSSProperties} />
            {hoverPercent !== null && <div className="hover-line" style={{ left: `${hoverPercent}%` }} />}
          </>
        )}
        {ready && showTrim && (
          <>
            {(trimStartPercent > 0 || trimEndPercent < 100) && (
              <>
                <div className="trim-excluded" style={{ left: 0, width: `${trimStartPercent}%` }} />
                <div className="selection-fill" style={{ left: `${trimStartPercent}%`, width: `${Math.max(0, trimEndPercent - trimStartPercent)}%` }} />
                <div className="trim-excluded" style={{ left: `${trimEndPercent}%`, right: 0 }} />
              </>
            )}
            <button
              type="button"
              tabIndex={-1}
              className="trim-handle trim-handle-start"
              data-edge={trimStartPercent <= 0 ? "start" : trimStartPercent >= 100 ? "end" : undefined}
              style={{ "--time-position": `${trimStartPercent}%` } as CSSProperties}
              onPointerDown={(event) => onStartTrimDrag("start", event)}
              onPointerMove={onUpdateTrimDrag}
              onPointerUp={onStopTrimDrag}
              onPointerCancel={onStopTrimDrag}
              aria-label="Drag trim start" />
            <button
              type="button"
              tabIndex={-1}
              className="trim-handle trim-handle-end"
              data-edge={trimEndPercent <= 0 ? "start" : trimEndPercent >= 100 ? "end" : undefined}
              style={{ "--time-position": `${trimEndPercent}%` } as CSSProperties}
              onPointerDown={(event) => onStartTrimDrag("end", event)}
              onPointerMove={onUpdateTrimDrag}
              onPointerUp={onStopTrimDrag}
              onPointerCancel={onStopTrimDrag}
              aria-label="Drag trim end" />
          </>
        )}
        <div ref={thumbnailGridRef} className="thumbnail-grid">
          {thumbnails.length ? (
            thumbnails.map((thumbnail, index) => (
              <div className="thumbnail-cell" key={`${thumbnail.time}-${index}`}>
                <img src={imageSource(thumbnail)} alt="" />
              </div>
            ))
          ) : (
            <span>{loading ? "Loading thumbnails…" : ready ? "No thumbnails available" : "No video loaded"}</span>
          )}
        </div>
        {waveformUrl && duration > 0 && visibleDuration > 0 && (
          <svg
            className="video-waveform-overlay"
            viewBox={`${(visibleStart / duration) * 1800} 0 ${(visibleDuration / duration) * 1800} 32`}
            preserveAspectRatio="none"
            role="img"
            aria-label="Video audio waveform"
          >
            <image href={waveformUrl} width="1800" height="64" />
          </svg>
        )}
      </div>
    </div>
  );
}
