import { Badge } from "@/components/ui/badge";
import { formatAudioLibraryDate } from "@/lib/audio-library";

function historyDateLabel(seconds: number) {
  const date = new Date(seconds * 1000);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(date);
}

export function groupAudioHistory<T>(items: T[], dateFor: (item: T) => number) {
  const groups = new Map<string, { label: string; items: T[] }>();
  for (const item of items) {
    const seconds = dateFor(item);
    const date = formatAudioLibraryDate(seconds);
    const group = groups.get(date);
    if (group) group.items.push(item);
    else groups.set(date, { label: historyDateLabel(seconds), items: [item] });
  }
  return [...groups.entries()];
}

export function AudioHistoryItem({ label, detail, duration, variations, onOpen, pressed, disabled }: {
  label: string;
  detail: string;
  duration?: number | null;
  variations?: number;
  onOpen?: () => void;
  pressed?: boolean;
  disabled?: boolean;
}) {
  const match = /^(.*?)(\.[^.]+)$/.exec(label);
  const stem = match ? match[1] : label;
  const tail = stem.length > 12 ? stem.slice(-6) : "";
  const content = <>
    <div className="audio-library-item-heading">
      <strong title={label}>
        <span>{tail ? stem.slice(0, -6) : stem}</span>
        {tail && <span className="audio-library-tail">{tail}</span>}
        {match && <span className="audio-library-extension">{match[2]}</span>}
      </strong>
      {duration != null && <small>{duration.toFixed(1)} s</small>}
      {variations != null && variations > 1 && <Badge variant="secondary" aria-label={`${variations} variations`}>×{variations}</Badge>}
    </div>
    <span className="audio-library-prompt">{detail}</span>
  </>;
  return onOpen ? <button type="button" className="audio-library-item" disabled={disabled} aria-pressed={pressed} onClick={onOpen}>
    {content}
  </button> : <div className="audio-library-item">{content}</div>;
}
