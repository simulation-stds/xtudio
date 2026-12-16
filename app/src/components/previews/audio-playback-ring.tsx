import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";

export function AudioPlaybackRing({ label, playing = false, progress = 0, disabled, onClick }: {
  label: string;
  playing?: boolean;
  progress?: number;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return <Button type="button" className="audio-playback-ring" variant="ghost" size="icon"
    aria-label={`${playing ? "Pause" : "Play"} ${label}`} disabled={disabled} onClick={onClick}>
    <svg viewBox="0 0 28 28" className="audio-playback-ring-track size-7" aria-hidden="true">
      <circle cx="14" cy="14" r="13" />
      {progress > 0 && <circle cx="14" cy="14" r="13" pathLength="100"
        strokeDasharray={`${Math.min(1, progress) * 100} 100`} transform="rotate(-90 14 14)" />}
    </svg>
    {playing ? <Pause className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
  </Button>;
}
