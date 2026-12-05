import { useId, useState, type Ref } from "react";
import { FieldLabel } from "@/components/app-controls";
import { Input } from "@/components/ui/input";
import { formatTimecode, parseTimecode } from "@/lib/media-utils";

export function TimecodeField({ className, label, help, value, minimum, maximum, disabled, onChange, inputRef }: {
  inputRef?: Ref<HTMLInputElement>;
  className?: string;
  label: string;
  help?: string;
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
    <div className={className}>
      <label>
        <FieldLabel help={help}>{label}</FieldLabel>
        <Input ref={inputRef} disabled={disabled} value={draft ?? formatTimecode(value)} spellCheck={false}
          aria-label={label} aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined}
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
      {invalid && <p className="timecode-field-error" id={errorId}>
        Enter a time from {formatTimecode(minimum)} to {formatTimecode(maximum)}.
      </p>}
    </div>
  );
}
