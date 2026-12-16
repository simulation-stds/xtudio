import { invoke } from "@tauri-apps/api/core";
import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatTimecode, localAssetSrc } from "@/lib/media-utils";

export function DubSourcePreview({ path, name, duration, active, onActivate, onPosition, onError }: {
  path: string;
  name: string;
  duration: number;
  active: boolean;
  onActivate: () => void;
  onPosition: (time: number, seek: boolean) => void;
  onError: (message: string) => void;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const reportError = useRef(onError);
  reportError.current = onError;
  const [url, setUrl] = useState("");
  const [waveform, setWaveform] = useState("");
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [time, setTime] = useState(0);
  const progress = Math.min(100, 100 * time / duration);

  useEffect(() => {
    let closed = false;
    void invoke<string | null>("audio_playback_url", { path }).then(result => {
      if (!closed) setUrl(result ?? localAssetSrc(path));
    }).catch(reason => {
      if (!closed) setError(String(reason));
    });
    void invoke<string | null>("generate_video_waveform", { path, duration }).then(result => {
      if (!closed && result) setWaveform(result);
    }).catch(() => undefined);
    return () => { closed = true; };
  }, [path, duration]);
  useEffect(() => { if (!active) audio.current?.pause(); }, [active]);
  useEffect(() => { if (error) reportError.current(error); }, [error]);

  function updateTime(value: number, seek = false) {
    setTime(value);
    if (seek || !audio.current?.paused) onPosition(value, seek);
  }

  return <section className="audio-reference-preview dub-source-preview" aria-label="Full source audio">
    <header>
      <span title={name}>Source · {name}</span>
      <code>{formatTimecode(time)} / {formatTimecode(duration)}</code>
    </header>
    <div>
      <Button type="button" size="icon" variant="ghost" disabled={!ready}
        aria-label={playing ? "Pause source audio" : "Play source audio"} onClick={() => {
          const el = audio.current;
          if (!el) return;
          if (!el.paused) { el.pause(); return; }
          onActivate();
          void el.play().catch(reason => {
            if (reason?.name !== "AbortError") setError(String(reason));
          });
        }}>
        {playing ? <Pause /> : <Play />}
      </Button>
      <div className="dub-source-scrubber">
        {waveform && <>
          <img src={waveform} alt="" draggable={false} />
          <img src={waveform} alt="" draggable={false} style={{ clipPath: `inset(0 ${100 - progress}% 0 0)` }} />
        </>}
        <span className="dub-source-playhead" style={{ left: `${progress}%` }} />
        <input type="range" min={0} max={duration} step="any" value={time} disabled={!ready}
          aria-label="Source playback position" aria-valuetext={formatTimecode(time)}
          onChange={event => {
            const next = event.currentTarget.valueAsNumber;
            if (audio.current) audio.current.currentTime = next;
            updateTime(next, true);
          }}
          onKeyDown={event => {
            const delta = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 :
              event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : undefined;
            if (delta === undefined) return;
            event.preventDefault();
            const next = Math.max(0, Math.min(duration, time + delta));
            if (audio.current) audio.current.currentTime = next;
            updateTime(next, true);
          }} />
      </div>
    </div>
    {error && <small role="status">Source audio unavailable</small>}
    {url && <audio ref={audio} src={url} preload="metadata"
      onLoadedMetadata={() => setReady(true)}
      onTimeUpdate={event => updateTime(event.currentTarget.currentTime)}
      onSeeked={event => updateTime(event.currentTarget.currentTime, true)}
      onPlay={event => { setPlaying(true); onPosition(event.currentTarget.currentTime, false); }}
      onPause={() => setPlaying(false)}
      onEnded={() => setPlaying(false)}
      onError={event => { setReady(false); setError(event.currentTarget.error?.message || "Could not play source audio."); }} />}
  </section>;
}
