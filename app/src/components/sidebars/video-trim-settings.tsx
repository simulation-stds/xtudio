import { formatTimecode } from "@/lib/media-utils";
import { TimecodeField } from "@/components/timecode-field";

export function VideoTrimSettings({ start, end, duration, disabled, onStart, onEnd }: {
  start: number;
  end: number;
  duration: number;
  disabled: boolean;
  onStart: (seconds: number) => void;
  onEnd: (seconds: number) => void;
}) {
  return (
    <div className="video-trim-settings">
      <h3>Trim range</h3>
      <TimecodeField className="video-trim-field" label="In point" value={start} minimum={0} maximum={end} disabled={disabled} onChange={onStart} />
      <TimecodeField className="video-trim-field" label="Out point" value={end} minimum={start} maximum={duration} disabled={disabled} onChange={onEnd} />
      <div className="video-trim-duration"><span>Duration</span><code>{formatTimecode(Math.max(0, end - start))}</code></div>
      <section>
        <h3>Preview</h3>
        <p>Drag the trim handles or enter In and Out times. Fit selection zooms the timeline.</p>
      </section>
    </div>
  );
}
