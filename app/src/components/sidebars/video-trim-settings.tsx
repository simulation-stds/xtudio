import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { formatTimecode, parseTimecode } from "@/lib/media-utils";

function TrimTimeField({ label, value, minimum, maximum, disabled, onChange }: {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  disabled: boolean;
  onChange: (seconds: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const errorId = useId();

  function commit() {
    if (draft === null) return;
    const next = parseTimecode(draft);
    // Display rounds to milliseconds, while the probe can return more precision.
    const valid = next !== null && next >= minimum - 0.0005 && next <= maximum + 0.0005;
    setInvalid(!valid);
    setDraft(null);
    if (valid) onChange(Math.max(minimum, Math.min(next, maximum)));
  }

  return (
    <div className="video-trim-field">
      <label>
        <span>{label}</span>
        <Input disabled={disabled} value={draft ?? formatTimecode(value)} spellCheck={false}
          aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined}
          onChange={event => { setInvalid(false); setDraft(event.currentTarget.value); }}
          onBlur={commit}
          onKeyDown={event => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            }
            if (event.key === "Escape") { setDraft(null); setInvalid(false); }
          }} />
      </label>
      {invalid && <p className="video-trim-error" id={errorId}>
        Enter a time from {formatTimecode(minimum)} to {formatTimecode(maximum)}.
      </p>}
    </div>
  );
}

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
      <TrimTimeField label="In point" value={start} minimum={0} maximum={end} disabled={disabled} onChange={onStart} />
      <TrimTimeField label="Out point" value={end} minimum={start} maximum={duration} disabled={disabled} onChange={onEnd} />
      <div className="video-trim-duration"><span>Duration</span><code>{formatTimecode(Math.max(0, end - start))}</code></div>
      <section>
        <h3>Preview</h3>
        <p>Drag the trim handles or enter In and Out times. Fit selection zooms the timeline.</p>
      </section>
    </div>
  );
}
