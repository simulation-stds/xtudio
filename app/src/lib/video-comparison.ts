/** Seek on the output frame grid; never seek beyond the last decoded frame. */
export function stepVideoFrame(time: number, direction: -1 | 1, fps: number, duration: number) {
  if (!Number.isFinite(fps) || fps <= 0 || !Number.isFinite(duration) || duration <= 0) return 0;
  const last = Math.max(0, Math.ceil(duration * fps - 1e-6) - 1);
  // Media clocks round timestamps to microseconds, including values just below a frame boundary.
  const current = Math.floor(Math.max(0, Number.isFinite(time) ? time : 0) * fps + 1e-3);
  return Math.max(0, Math.min(last, current + direction)) / fps;
}

/** The output owns the clock and audio. The original follows its source offset. */
export function attachVideoComparison(result: HTMLVideoElement, source: HTMLVideoElement,
  { sourceStart = 0, sourceFps = 30, requestFrame = requestAnimationFrame, cancelFrame = cancelAnimationFrame }: {
    sourceStart?: number; sourceFps?: number;
    requestFrame?: typeof requestAnimationFrame; cancelFrame?: typeof cancelAnimationFrame;
  } = {}) {
  let frame: number | undefined;
  let waiting = false;
  let disposed = false;
  const threshold = Math.min(0.04, 0.5 / (sourceFps > 0 ? sourceFps : 30));
  function sync(force = false) {
    if (disposed || source.readyState < 1) return;
    const target = Math.max(0, Math.min(Number.isFinite(source.duration) ? source.duration : Infinity, sourceStart + result.currentTime));
    const drift = Math.abs(source.currentTime - target);
    if (drift > (force || result.paused ? 1e-6 : threshold) && (force || !source.seeking)) source.currentTime = target;
    source.playbackRate = result.playbackRate;
    if (waiting || result.paused || result.seeking || result.ended || result.readyState < 3) source.pause();
    else if (source.paused) void source.play().catch(() => {});
  }
  function tick() {
    frame = undefined;
    sync();
    if (!disposed && !result.paused && !result.ended) frame = requestFrame(tick);
  }
  function follow() {
    sync();
    if (!result.paused && !result.ended && frame === undefined) frame = requestFrame(tick);
  }
  function align() { sync(true); }
  function suspend() { waiting = true; source.pause(); }
  function resume() { waiting = false; follow(); }
  const events = ["timeupdate", "play", "pause", "ratechange", "ended"];
  for (const event of events) result.addEventListener(event, follow);
  result.addEventListener("waiting", suspend);
  result.addEventListener("seeking", suspend);
  result.addEventListener("playing", resume);
  result.addEventListener("canplay", resume);
  const seeked = () => { waiting = false; align(); follow(); };
  result.addEventListener("seeked", seeked);
  source.addEventListener("loadedmetadata", align);
  source.addEventListener("canplay", follow);
  source.muted = true;
  align(); follow();
  return () => {
    disposed = true;
    if (frame !== undefined) cancelFrame(frame);
    for (const event of events) result.removeEventListener(event, follow);
    result.removeEventListener("waiting", suspend);
    result.removeEventListener("seeking", suspend);
    result.removeEventListener("playing", resume);
    result.removeEventListener("canplay", resume);
    result.removeEventListener("seeked", seeked);
    source.removeEventListener("loadedmetadata", align);
    source.removeEventListener("canplay", follow);
    source.pause();
  };
}
