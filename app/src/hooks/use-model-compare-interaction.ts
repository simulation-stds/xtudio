import { useRef, useState, type PointerEvent, type WheelEvent } from "react";

type ComparePan = {
  x: number;
  y: number;
};

export function useModelCompareInteraction(constrainPan = false, fittedSize?: { width: number; height: number }, maxZoom = 10) {
  const compareViewRef = useRef<HTMLDivElement | null>(null);
  const [compareSplit, setCompareSplit] = useState(50);
  const [compareZoom, setCompareZoom] = useState(1);
  const [comparePan, setComparePan] = useState<ComparePan>({ x: 0, y: 0 });
  const [compareDragMode, setCompareDragMode] = useState<"split" | "pan" | null>(null);
  const [comparePanStart, setComparePanStart] = useState({ x: 0, y: 0, panX: 0, panY: 0 });

  function boundedPan(pan: ComparePan, zoom: number) {
    const view = compareViewRef.current;
    if (!constrainPan || !view) return pan;
    const width = fittedSize?.width ?? view.clientWidth;
    const height = fittedSize?.height ?? view.clientHeight;
    const maxX = Math.max(0, (width * zoom - view.clientWidth) / 2);
    const maxY = Math.max(0, (height * zoom - view.clientHeight) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, pan.x)),
      y: Math.max(-maxY, Math.min(maxY, pan.y)),
    };
  }

  const visiblePan = boundedPan(comparePan, compareZoom);
  const compareTransform = `translate(${visiblePan.x}px, ${visiblePan.y}px) scale(${compareZoom})`;

  function resetCompareInteraction() {
    setCompareSplit(50);
    setCompareZoom(1);
    setComparePan({ x: 0, y: 0 });
  }

  function setCompareSplitFromClient(clientX: number) {
    const bounds = compareViewRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const value = ((clientX - bounds.left) / bounds.width) * 100;
    setCompareSplit(Math.max(0, Math.min(100, value)));
  }

  function startCompareInteraction(event: PointerEvent<HTMLDivElement>, splitOnly = false) {
    const target = event.target as HTMLElement;
    if (target.closest("button, select")) return;

    const bounds = event.currentTarget.getBoundingClientRect();
    const splitX = bounds.left + (bounds.width * compareSplit) / 100;
    const nearDivider = Math.abs(event.clientX - splitX) <= 28;
    event.currentTarget.setPointerCapture(event.pointerId);

    if (!nearDivider && !splitOnly) {
      setCompareDragMode("pan");
      setComparePanStart({
        x: event.clientX,
        y: event.clientY,
        panX: visiblePan.x,
        panY: visiblePan.y,
      });
      return;
    }

    setCompareDragMode("split");
    setCompareSplitFromClient(event.clientX);
  }

  function updateCompareInteraction(event: PointerEvent<HTMLDivElement>) {
    if (!compareDragMode) return;
    if (compareDragMode === "pan") {
      setComparePan(boundedPan({
        x: comparePanStart.panX + event.clientX - comparePanStart.x,
        y: comparePanStart.panY + event.clientY - comparePanStart.y,
      }, compareZoom));
      return;
    }
    setCompareSplitFromClient(event.clientX);
  }

  function stopCompareInteraction(event: PointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setCompareDragMode(null);
  }

  function scrollCompare(event: WheelEvent<HTMLDivElement>) {
    event.preventDefault();
    const bounds = compareViewRef.current?.getBoundingClientRect();
    const nextZoom = Math.max(1, Math.min(maxZoom, Number((compareZoom + (event.deltaY < 0 ? 0.2 : -0.2)).toFixed(2))));
    if (!bounds || nextZoom === compareZoom) return;

    const anchorX = event.clientX - bounds.left - bounds.width / 2;
    const anchorY = event.clientY - bounds.top - bounds.height / 2;
    const ratio = nextZoom / Math.max(0.001, compareZoom);
    setCompareZoom(nextZoom);
    setComparePan(current => {
      const pan = boundedPan(current, compareZoom);
      return boundedPan({
        x: anchorX - ratio * (anchorX - pan.x),
        y: anchorY - ratio * (anchorY - pan.y),
      }, nextZoom);
    });
  }

  return {
    compareViewRef,
    compareSplit,
    compareZoom,
    compareTransform,
    comparePan: visiblePan,
    compareDragMode,
    setCompareSplit,
    setCompareZoom,
    setComparePan,
    resetCompareInteraction,
    startCompareInteraction,
    updateCompareInteraction,
    stopCompareInteraction,
    scrollCompare,
  };
}
