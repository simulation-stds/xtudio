import type { Ref } from "react";
import { Button } from "@/components/ui/button";
import { TimecodeField } from "@/components/timecode-field";
import type { useAudioTools } from "@/hooks/use-audio-tools";

export function AudioOutputBar({ audio, startInput }: { audio: ReturnType<typeof useAudioTools>; startInput: Ref<HTMLInputElement> }) {
  const duration = audio.metadata?.duration ?? 0;
  const end = audio.trimEnd;
  const selectedDuration = Math.max(0, end - audio.trimStart);

  return (
    <footer className="audio-output-bar">
      <div className="audio-output-scope" role="group" aria-label="Output scope">
        <span>{audio.action === "trim" ? "Range" : "Output scope"}</span>
        <div className="audio-range-options">
          <Button type="button" variant="ghost" aria-pressed={!audio.exportSelection} onClick={() => audio.setExportSelection(false)}>Full audio</Button>
          <Button type="button" variant="ghost" aria-pressed={audio.exportSelection} onClick={() => audio.setExportSelection(true)}>Selection</Button>
        </div>
      </div>
      <TimecodeField inputRef={startInput} label="In" className="audio-time-field" value={audio.trimStart} minimum={0} maximum={end}
        disabled={!duration} onChange={audio.updateTrimStart} />
      <TimecodeField label="Out" className="audio-time-field" value={end} minimum={audio.trimStart} maximum={duration}
        disabled={!duration} onChange={audio.updateTrimEnd} />
      <div className="audio-range-duration"><span>Duration</span><code>{selectedDuration.toFixed(3)} s</code></div>
    </footer>
  );
}
