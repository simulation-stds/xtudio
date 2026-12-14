import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { AudioTimeRuler } from "@/components/previews/audio-time-ruler";
import { AudioTransport } from "@/components/previews/audio-transport";
import { Switch } from "@/components/ui/switch";
import type { AudioModelOutput } from "@/hooks/use-audio-tools";
import { createAudioContext, decodeAudioBuffer, drawWaveform, getWaveformPeaks } from "@/lib/audio-waveform";
import { localAssetSrc } from "@/lib/media-utils";

const stemColors: Readonly<Record<string, string>> = {
  Dialogue: "#a7f06b",
  Music: "#77c5ff",
  Effects: "#f1bb70",
  Original: "#77c5ff",
  Cleaned: "#a7f06b",
  Generated: "#a7f06b",
};

export type AudioStemOutput = AudioModelOutput & { id?: string; details?: string };
const trackId = (output: AudioStemOutput) => output.id ?? output.path;

type DecodedStem = {
  output: AudioStemOutput;
  buffer: AudioBuffer;
  gain: GainNode;
  peaks: number[][];
};

type StemPlayback = {
  context: AudioContext;
  output: GainNode;
  stems: DecodedStem[];
  sources: AudioBufferSourceNode[];
  duration: number;
  offset: number;
  startedAt: number;
  rate: number;
};

function position(playback: StemPlayback) {
  const elapsed = playback.sources.length ? Math.max(0, playback.context.currentTime - playback.startedAt) : 0;
  return Math.min(playback.duration, playback.offset + elapsed * playback.rate);
}

function stop(playback: StemPlayback, offset: number) {
  for (const source of playback.sources) {
    source.stop();
    source.disconnect();
  }
  playback.sources = [];
  playback.offset = offset;
}

function start(playback: StemPlayback, offset: number, rate: number) {
  stop(playback, offset);
  playback.rate = rate;
  playback.startedAt = playback.context.currentTime + 0.02;
  for (const { buffer, gain } of playback.stems) {
    if (offset >= buffer.duration) continue;
    const source = playback.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(gain);
    source.start(playback.startedAt, offset);
    playback.sources.push(source);
  }
}

export function AudioStemTracks({ outputs, speed, onSpeedChange, label, renderSettings, independent = false, initialEnabled, onEnabledChange, insetWaveforms = false, loopPlayback = false, hideTransportSettings = false, onPreviewError }: {
  outputs: AudioStemOutput[];
  label?: string;
  independent?: boolean;
  initialEnabled?: string[];
  onEnabledChange?: (ids: string[]) => void;
  insetWaveforms?: boolean;
  loopPlayback?: boolean;
  hideTransportSettings?: boolean;
  onPreviewError?: (error: string) => void;
  speed: number;
  onSpeedChange: (speed: number) => void;
  renderSettings: (onChange: (speed: number) => void) => ReactNode;
}) {
  const transport = useRef<StemPlayback | null>(null);
  const playerRef = useRef<HTMLElement>(null);
  const requestId = useRef(0);
  const [decoded, setDecoded] = useState<DecodedStem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const reportError = useRef(onPreviewError);
  reportError.current = onPreviewError;
  useEffect(() => { if (error) reportError.current?.(error); }, [error]);
  const [enabled, setEnabled] = useState(true);
  const comparison = outputs.some(({ label }) => label === "Original");
  const [mutedStems, setMutedStems] = useState<string[]>(() =>
    outputs.filter((output) => initialEnabled ? !initialEnabled.includes(trackId(output)) : output.label === "Original").map(trackId),
  );
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const duration = Math.max(0, ...decoded.map(({ buffer }) => buffer.duration));

  useEffect(() => {
    const abort = new AbortController();
    let context: AudioContext;
    try {
      context = createAudioContext();
    } catch (error) {
      setError(`Audio preview unavailable: ${String(error)}`);
      setLoading(false);
      return;
    }
    const outputGain = context.createGain();
    outputGain.connect(context.destination);
    const playback: StemPlayback = { context, output: outputGain, stems: [], sources: [], duration: 0, offset: 0, startedAt: 0, rate: 1 };
    transport.current = playback;

    void Promise.allSettled(outputs.map(async (output) => {
      const buffer = await decodeAudioBuffer(context, localAssetSrc(output.path), abort.signal);
      const gain = context.createGain();
      gain.gain.value = (initialEnabled ? initialEnabled.includes(trackId(output)) : output.label !== "Original") ? 1 : 0;
      gain.connect(outputGain);
      return { output, buffer, gain, peaks: getWaveformPeaks(buffer) };
    })).then((results) => {
      if (abort.signal.aborted) return;
      const stems = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
      if (reportError.current && stems.length !== outputs.length) {
        const failed = outputs.filter((_, index) => results[index].status === "rejected");
        setError(`Could not load ${failed.map(output => output.label).join(" and ")} for playback.`);
      }
      playback.stems = stems;
      playback.duration = Math.max(0, ...stems.map(({ buffer }) => buffer.duration));
      setDecoded(stems);
      setLoading(false);
    });

    return () => {
      abort.abort();
      stop(playback, 0);
      transport.current = null;
      void context.close().catch(() => {});
    };
  }, [outputs]);

  useEffect(() => {
    if (!playing) return;
    let frame: number;
    const update = () => {
      const playback = transport.current;
      if (!playback) return;
      const next = position(playback);
      setTime(next);
      if (next >= playback.duration) {
        if (loopPlayback) { start(playback, 0, speed); setTime(0); frame = requestAnimationFrame(update); }
        else { stop(playback, next); setPlaying(false); }
      } else {
        frame = requestAnimationFrame(update);
      }
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [playing, loopPlayback, speed]);

  useEffect(() => {
    const playback = transport.current;
    if (playback?.sources.length && playback.rate !== speed) start(playback, position(playback), speed);
  }, [speed]);

  async function togglePlayback() {
    const playback = transport.current;
    if (!playback?.duration) return;
    const request = ++requestId.current;
    if (playback.sources.length) {
      const offset = position(playback);
      stop(playback, offset);
      setTime(offset);
      setPlaying(false);
      return;
    }
    try {
      await playback.context.resume();
      if (request !== requestId.current || transport.current !== playback) return;
      start(playback, playback.offset >= playback.duration ? 0 : playback.offset, speed);
      setPlaying(true);
      setError("");
    } catch (error) {
      if (transport.current === playback) setError(`Playback failed: ${String(error)}`);
    }
  }

  function changeSpeed(rate: number) {
    const playback = transport.current;
    if (playback?.sources.length) start(playback, position(playback), rate);
    onSpeedChange(rate);
  }

  function timeFromPointer(event: PointerEvent<HTMLElement>) {
    const { left, width } = (event.currentTarget.querySelector("canvas") ?? event.currentTarget).getBoundingClientRect();
    if (!duration || !width) return null;
    return Math.max(0, Math.min(1, (event.clientX - left) / width)) * duration;
  }

  function hover(event: PointerEvent<HTMLElement>) {
    setHoverTime(timeFromPointer(event));
  }

  function clearHover() {
    setHoverTime(null);
  }

  function seek(event: PointerEvent<HTMLElement>) {
    const offset = timeFromPointer(event);
    if (offset === null) return;
    setHoverTime(offset);
    seekTo(offset);
  }

  function seekTo(offset: number) {
    const playback = transport.current;
    if (!playback) return;
    if (playback.sources.length && offset < playback.duration) {
      start(playback, offset, speed);
    } else {
      stop(playback, offset);
      setPlaying(false);
    }
    setTime(offset);
  }

  function toggleStem(stem: DecodedStem, on: boolean) {
    const id = trackId(stem.output);
    const next = comparison && on && !independent
      ? outputs.filter((output) => trackId(output) !== id).map(trackId)
      : on ? mutedStems.filter((item) => item !== id) : [...mutedStems, id];
    for (const candidate of decoded) candidate.gain.gain.value = next.includes(trackId(candidate.output)) ? 0 : 1;
    setMutedStems(next);
    onEnabledChange?.(outputs.filter((output) => !next.includes(trackId(output))).map(trackId));
  }

  function setOutputEnabled(on: boolean) {
    if (transport.current) transport.current.output.gain.value = on ? 1 : 0;
    setEnabled(on);
  }

  return (
    <section className="audio-stem-mixer" aria-label={label ?? "Audio results"} ref={playerRef}>
      <div className="audio-stem-tracks">
        <AudioTimeRuler start={0} end={duration} hoverTime={hoverTime} currentTime={time} onSeek={seekTo}
          onPointerMove={hover} onPointerLeave={clearHover} onPointerDown={seek} />
        {outputs.map((output) => {
          const stem = decoded.find(({ output: item }) => trackId(item) === trackId(output));
          return (
            <article className="audio-waveform audio-stem-track" key={trackId(output)} aria-label={output.label}
              onPointerMove={hover} onPointerLeave={clearHover} onPointerDown={seek}>
              {stem ? (
                <StemWaveform playedUntil={time} peaks={stem.peaks} color={insetWaveforms ? undefined : stemColors[output.label]}
                  duration={stem.buffer.duration} totalDuration={insetWaveforms ? duration : undefined} neutral={insetWaveforms} />
              ) : (
                <span className="audio-stem-status">{loading ? "Loading waveform…" : "Preview unavailable"}</span>
              )}
              {duration > 0 && <div className="audio-stem-playhead"><div className="audio-playhead" style={{ left: `${time / duration * 100}%` }} /></div>}
              <header className="audio-stem-header">
                <div className="audio-stem-label"><strong title={output.path}>{output.label}</strong>{output.details && <small>{output.details}</small>}</div>
                <div className="audio-stem-actions" onPointerDown={(event) => event.stopPropagation()}>
                  <Switch aria-label={`Enable ${output.label}`} disabled={!stem}
                    checked={!mutedStems.includes(trackId(output))} onCheckedChange={(on) => stem && toggleStem(stem, on)} />
                </div>
              </header>
            </article>
          );
        })}
      </div>
      {error && !onPreviewError && <p role="status">{error}</p>}
      <AudioTransport
        ready={duration > 0} playing={playing} muted={!enabled} currentTime={time} duration={duration}
        onToggle={() => void togglePlayback()} onMute={() => setOutputEnabled(!enabled)}
        onStart={() => seekTo(0)} onEnd={() => seekTo(duration)} settings={hideTransportSettings ? undefined : renderSettings(changeSpeed)} />
    </section>
  );
}

function StemWaveform({ peaks, color, duration, totalDuration, neutral = false, playedUntil }: { peaks: number[][]; color?: string; duration?: number; totalDuration?: number; neutral?: boolean; playedUntil?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();
      const scale = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext("2d");
      if (!context) return;
      context.setTransform(scale, 0, 0, scale, 0, 0);
      const style = getComputedStyle(canvas);
      const background = style.getPropertyValue(neutral ? "--app-panel" : "--app-canvas").trim();
      const ink = color ?? (neutral ? style.getPropertyValue("--app-text-muted").trim() : undefined);
      context.fillStyle = background; context.fillRect(0, 0, width, height);
      const drawWidth = totalDuration && duration ? width * Math.min(1, duration / totalDuration) : width;
      drawWaveform(context, drawWidth, height, peaks, false, 0, duration || totalDuration || 1, duration || totalDuration || 1, ink,
        neutral ? { background, selectedColor: ink || "", selectionStart: -1, selectionEnd: -1 } : undefined, playedUntil);
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [color, peaks, duration, totalDuration, neutral, playedUntil]);
  return <canvas ref={canvasRef} aria-hidden="true" />;
}
