import type { ReactNode } from "react";
import { Maximize, Pause, Play, Settings, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import { Popover } from "radix-ui";
import { Button } from "@/components/ui/button";
import { formatTimecode } from "@/lib/media-utils";

export function AudioTransport({ ready, playing, muted, currentTime, duration, onToggle, onMute, onStart, onEnd,
  selection, onToggleSelection, onFullScreen, settings, floating = false }: {
  ready: boolean;
  playing: boolean;
  muted: boolean;
  currentTime: number;
  duration: number;
  onToggle: () => void;
  onMute: () => void;
  onStart: () => void;
  onEnd: () => void;
  selection?: boolean;
  onToggleSelection?: () => void;
  onFullScreen?: () => void;
  settings?: ReactNode;
  floating?: boolean;
}) {
  return (
    <div className="audio-transport" data-floating={floating} role="group" aria-label="Audio playback controls">
      <code className="audio-transport-time">{formatTimecode(currentTime)} / {formatTimecode(duration)}</code>
      <div className="audio-transport-main">
        <Button type="button" variant="ghost" size="icon" disabled={!ready} aria-label="Go to start" title="Go to start" onClick={onStart}>
          <SkipBack aria-hidden="true" />
        </Button>
        <Button type="button" variant="ghost" disabled={!ready} onClick={onToggle} aria-label={playing ? "Pause" : "Play"}>
          {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          {floating && (playing ? "Pause" : "Play")}
        </Button>
        <Button type="button" variant="ghost" size="icon" disabled={!ready} aria-label="Go to end" title="Go to end" onClick={onEnd}>
          <SkipForward aria-hidden="true" />
        </Button>
      </div>
      <div className="audio-transport-actions">
        {onToggleSelection && <Button type="button" variant="ghost" disabled={!ready} aria-pressed={selection}
          onClick={onToggleSelection}>Play selection only</Button>}
        <Button type="button" variant="ghost" size="icon" disabled={!ready}
          aria-label={muted ? "Unmute" : "Mute"} title={muted ? "Unmute" : "Mute"} onClick={onMute}>
          {muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
        </Button>
        {onFullScreen && <Button type="button" variant="ghost" size="icon" disabled={!ready} aria-label="Toggle full screen" title="Toggle full screen" onClick={onFullScreen}>
          <Maximize aria-hidden="true" />
        </Button>}
        {settings && <Popover.Root>
          <Popover.Trigger asChild>
            <Button type="button" variant="ghost" size="icon" aria-label="Preview settings" title="Preview settings">
              <Settings aria-hidden="true" />
            </Button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content side="top" align="end" sideOffset={8} className="video-preview-settings" aria-label="Audio preview settings">
              {settings}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>}
      </div>
    </div>
  );
}
