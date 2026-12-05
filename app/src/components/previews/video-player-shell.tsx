import type { ReactEventHandler, ReactNode, RefObject } from "react";
import { Pause, Play, Settings, Volume2, VolumeX, X } from "lucide-react";
import { Popover } from "radix-ui";
import { FieldLabel, SecondaryButton } from "@/components/app-controls";

type VideoMetadata = {
  duration: number;
  fps: number;
  width: number;
  height: number;
  codec: string;
};

export function VideoPlayerShell({
  caption,
  transportControls,
  videoRef,
  videoSrc,
  isVideoMuted,
  loopPlayback,
  metadata,
  loading,
  isVideoPlaying,
  currentTime,
  duration,
  onCanPlay,
  onError,
  onTimeUpdate,
  onPlay,
  onPause,
  onEnded,
  onTogglePlayback,
  onToggleMute,
  previewSettings,
  formatTime,
}: {
  caption?: ReactNode;
  transportControls?: ReactNode;
  videoRef: RefObject<HTMLVideoElement | null>;
  videoSrc: string;
  isVideoMuted: boolean;
  loopPlayback: boolean;
  metadata: VideoMetadata | null;
  loading: boolean;
  isVideoPlaying: boolean;
  currentTime: number;
  duration: number;
  onCanPlay: () => void;
  onError: ReactEventHandler<HTMLVideoElement>;
  onTimeUpdate: ReactEventHandler<HTMLVideoElement>;
  onPlay: () => void;
  onPause: () => void;
  onEnded: () => void;
  onTogglePlayback: () => void;
  onToggleMute: () => void;
  previewSettings: ReactNode;
  formatTime: (seconds: number) => string;
}) {
  return (
    <div className="video-shell">
      <video
        ref={videoRef}
        src={videoSrc || undefined}
        muted={isVideoMuted}
        loop={loopPlayback}
        onCanPlay={onCanPlay}
        onError={onError}
        onTimeUpdate={onTimeUpdate}
        onPlay={onPlay}
        onPause={onPause}
        onEnded={onEnded} />
      {caption}
      {!videoSrc && (loading || metadata) && (
        <p className="video-preview-empty" role="status">
          {loading ? "Loading preview…" : "Preview unavailable. See Log for details."}
        </p>
      )}
      <PreviewControls
        ready={Boolean(videoSrc)} playing={isVideoPlaying} muted={isVideoMuted}
        currentTime={currentTime} duration={duration} formatTime={formatTime}
        onTogglePlayback={onTogglePlayback} onToggleMute={onToggleMute}
        previewSettings={previewSettings} transportControls={transportControls} />
    </div>
  );
}

export function PreviewControls({
  ready, playing, muted, currentTime, duration, formatTime, onTogglePlayback,
  onToggleMute, previewSettings, transportControls,
}: {
  transportControls?: ReactNode;
  ready: boolean;
  playing: boolean;
  muted: boolean;
  currentTime: number;
  duration: number;
  formatTime: (seconds: number) => string;
  onTogglePlayback: () => void;
  onToggleMute: () => void;
  previewSettings: ReactNode;
}) {
  return (
    <Popover.Root>
      <Popover.Anchor asChild>
        <div className="video-controls-overlay">
          <button type="button" disabled={!ready} onClick={onTogglePlayback} aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause" : "Play"}>
            {playing ? <Pause className="app-icon" /> : <Play className="app-icon" />}
          </button>
          {transportControls}
          <span className="video-timecode">{formatTime(currentTime)} / {formatTime(duration)}</span>
          <button type="button" disabled={!ready} onClick={onToggleMute} aria-label={muted ? "Unmute" : "Mute"} title={muted ? "Unmute" : "Mute"}>
            {muted ? <VolumeX className="app-icon" /> : <Volume2 className="app-icon" />}
          </button>
          {previewSettings && (
            <Popover.Trigger className="video-control-settings" aria-label="Playback settings" title="Playback settings">
              <Settings className="app-icon" />
            </Popover.Trigger>
          )}
        </div>
      </Popover.Anchor>
      {previewSettings && (
        <Popover.Portal>
          <Popover.Content className="video-preview-settings video-playback-popover" side="top" align="center" sideOffset={8} aria-label="Playback settings">
            <header className="inspector-popover-heading">
              <h3>Playback settings</h3>
              <Popover.Close aria-label="Close playback settings"><X size={16} /></Popover.Close>
            </header>
            {previewSettings}
          </Popover.Content>
        </Popover.Portal>
      )}
    </Popover.Root>
  );
}

export function PreviewRangeActions({
  medium, isFitted, canFit, isLoading, ready, onFit, onShowFull,
}: {
  medium: "Audio" | "Video";
  isFitted: boolean;
  canFit: boolean;
  isLoading: boolean;
  ready: boolean;
  onFit: () => void;
  onShowFull: () => void;
}) {
  const disabled = isLoading || !ready;
  return (
    <>
      {medium === "Audio" && <FieldLabel help="Fit the timeline to the selected range, or restore the full preview.">Range</FieldLabel>}
      <div className="preview-range-actions" role="group" aria-label="Preview range" aria-busy={isLoading}>
        <SecondaryButton type="button" disabled={disabled || (!canFit && !isFitted)} onClick={canFit ? onFit : onShowFull}>
          {isFitted && !canFit ? `Show full ${medium.toLowerCase()}` : "Fit to selection"}
        </SecondaryButton>
        {isFitted && canFit && <SecondaryButton type="button" disabled={disabled} onClick={onShowFull}>Show full {medium.toLowerCase()}</SecondaryButton>}
      </div>
    </>
  );
}
