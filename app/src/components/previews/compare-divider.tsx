import type { KeyboardEvent } from "react";
import imageCompareArrow from "@/assets/image-compare-arrow.svg";

export function CompareDivider({ split, onChange, beforeLabel = "Original" }: {
  split: number;
  onChange: (value: number) => void;
  beforeLabel?: string;
}) {
  function adjustSplit(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 10 : 1;
    const targets: Record<string, number> = {
      ArrowLeft: split - step,
      ArrowRight: split + step,
      ArrowDown: split - step,
      ArrowUp: split + step,
      Home: 0,
      End: 100,
    };
    const next = targets[event.key];
    if (typeof next !== "number") return;
    event.preventDefault();
    onChange(Math.max(0, Math.min(100, next)));
  }

  return (
    <div className="compare-divider" role="slider" tabIndex={0} aria-label="Comparison split"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(split)}
      aria-valuetext={`${Math.round(split)}% ${beforeLabel} visible`} onKeyDown={adjustSplit} style={{ left: `${split}%` }}>
      <span className="compare-handle"><img src={imageCompareArrow} alt="" draggable={false} /></span>
    </div>
  );
}
