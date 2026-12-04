import { useCallback, useState, type Dispatch, type PointerEvent, type SetStateAction } from "react";

type UseVideoTrimInteractionArgs = {
  duration: number;
  trimStart: number;
  trimEnd: number;
  previewStart: number;
  previewEnd: number;
  timelineTimeFromClientX: (clientX: number) => number;
  setTrimStart: Dispatch<SetStateAction<number>>;
  setTrimEnd: Dispatch<SetStateAction<number>>;
  setPreviewStart: Dispatch<SetStateAction<number>>;
  setPreviewEnd: Dispatch<SetStateAction<number>>;
};

export function useVideoTrimInteraction({
  duration,
  trimStart,
  trimEnd,
  previewStart,
  previewEnd,
  timelineTimeFromClientX,
  setTrimStart,
  setTrimEnd,
  setPreviewStart,
  setPreviewEnd,
}: UseVideoTrimInteractionArgs) {
  const [trimDrag, setTrimDrag] = useState<"start" | "end" | null>(null);

  const setStart = useCallback(
    (value: number) => {
      const start = Math.max(0, Math.min(value, trimEnd));
      setTrimStart(start);
      if (previewEnd && start < previewStart) setPreviewStart(start);
    },
    [previewEnd, previewStart, setPreviewStart, setTrimStart, trimEnd],
  );

  const setEnd = useCallback(
    (value: number) => {
      const end = Math.max(trimStart, Math.min(value, duration));
      setTrimEnd(end);
      if (end > previewEnd) setPreviewEnd(end);
    },
    [duration, previewEnd, setPreviewEnd, setTrimEnd, trimStart],
  );

  const startTrimDrag = useCallback((kind: "start" | "end", event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!duration) return;
    const time = timelineTimeFromClientX(event.clientX);
    if (kind === "start") setStart(time);
    else setEnd(time);
    setTrimDrag(kind);
    event.currentTarget.setPointerCapture(event.pointerId);
  }, [duration, setStart, setEnd, timelineTimeFromClientX]);

  const updateTrimDrag = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      if (!trimDrag || !duration) return;
      const value = timelineTimeFromClientX(event.clientX);
      if (trimDrag === "start") {
        setStart(value);
      } else {
        setEnd(value);
      }
    },
    [duration, setEnd, setStart, timelineTimeFromClientX, trimDrag],
  );

  const stopTrimDrag = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      if (!trimDrag) return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      setTrimDrag(null);
    },
    [trimDrag],
  );

  return {
    setStart,
    setEnd,
    startTrimDrag,
    updateTrimDrag,
    stopTrimDrag,
  };
}
