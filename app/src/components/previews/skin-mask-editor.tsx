import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { CircleDotDashed, Crop, Eraser, Hand, Maximize, Paintbrush, ScanFace, Undo2, type LucideIcon } from "lucide-react";
import { FieldLabel, PrimaryButton, RangeControl, SecondaryButton } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { DetectedSkinMask, SkinCrop, SkinDetectionMode, SkinPoint, SkinStroke } from "@/lib/skin-mask";

type SkinMaskEditorProps = {
  active: boolean;
  src: string;
  autoMask: DetectedSkinMask | null;
  mode: SkinDetectionMode;
  onModeChange: (mode: SkinDetectionMode) => void;
  crop: SkinCrop | null;
  onCropChange: (crop: SkinCrop | null) => void;
  coverage: number;
  onCoverageChange: (coverage: number) => void;
  onDetect: () => void;
  onClear: () => void;
  detecting: boolean;
  strokes: SkinStroke[];
  onStrokesChange: (strokes: SkinStroke[]) => void;
  onApply: () => void;
  onClose: () => void;
  busy: boolean;
};

const MASK_PREVIEW_LIMIT = 1600;

type MaskGesture =
  | { kind: "crop"; pointerId: number; start: SkinPoint }
  | { kind: "stroke"; pointerId: number; stroke: SkinStroke }
  | { kind: "pan"; pointerId: number; x: number; y: number; left: number; top: number; temporary: boolean };

type MaskTool = "brush" | "eraser" | "crop" | "pan";
type MaskEdit = { kind: "crop"; previous: SkinCrop | null } | { kind: "stroke" };
type ZoomAnchor = { clientX: number; clientY: number; x: number; y: number };

function cropBetween([x0, y0]: SkinPoint, [x1, y1]: SkinPoint): SkinCrop {
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
}

function drawStroke(context: CanvasRenderingContext2D, stroke: SkinStroke, points = stroke.points) {
  const { width, height } = context.canvas;
  context.globalCompositeOperation = stroke.erase ? "destination-out" : "source-over";
  context.fillStyle = context.strokeStyle = "#78ef9b";
  context.lineWidth = stroke.width * Math.min(width, height);
  context.lineCap = context.lineJoin = "round";
  const [first, ...rest] = points;
  context.beginPath();
  if (rest.length) {
    context.moveTo(first[0] * width, first[1] * height);
    for (const [x, y] of rest) context.lineTo(x * width, y * height);
    context.stroke();
  } else {
    context.arc(first[0] * width, first[1] * height, context.lineWidth / 2, 0, 2 * Math.PI);
    context.fill();
  }
}

function maskPoint(event: PointerEvent<HTMLCanvasElement>): SkinPoint {
  const rect = event.currentTarget.getBoundingClientRect();
  return [
    Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
    Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
  ];
}

function outsideCrop([left, top, right, bottom]: SkinCrop) {
  const x = `${left * 100}%`;
  const y = `${top * 100}%`;
  const endX = `${right * 100}%`;
  const endY = `${bottom * 100}%`;
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x} ${y}, ${endX} ${y}, ${endX} ${endY}, ${x} ${endY}, ${x} ${y})`;
}

function MaskIconButton({ label, icon: Icon, onClick, disabled, pressed }: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={label} aria-pressed={pressed}
          disabled={disabled} onClick={onClick}><Icon aria-hidden="true" /></Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function useSkinMaskEditor({
  active, src, autoMask, mode, onModeChange, crop, onCropChange, coverage, onCoverageChange,
  onDetect, onClear, detecting, strokes, onStrokesChange, onApply, onClose, busy,
}: SkinMaskEditorProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const scrollport = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const shade = useRef<HTMLCanvasElement>(null);
  const shadeFrame = useRef<number | null>(null);
  const brushPreview = useRef<HTMLDivElement>(null);
  const gesture = useRef<MaskGesture | null>(null);
  const [tool, setTool] = useState<MaskTool>("brush");
  const drawingCrop = tool === "crop";
  const [history, setHistory] = useState<MaskEdit[]>([]);
  const [zoom, setZoom] = useState(100);
  const zoomAnchor = useRef<ZoomAnchor | null>(null);
  const [panning, setPanning] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [draftCrop, setDraftCrop] = useState<SkinCrop | null>(null);
  const cropOutline = draftCrop ?? crop;
  const [imageSize, setImageSize] = useState({ src: "", width: 0, height: 0 });
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [brushSize, setBrushSize] = useState(5);
  const [eraserSize, setEraserSize] = useState(5);
  const [failedSrc, setFailedSrc] = useState("");
  const [maskImage, setMaskImage] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    gesture.current = null;
    zoomAnchor.current = null;
    setZoom(100);
    setPanning(false);
    setSpaceHeld(false);
    setHistory([]);
    setTool("brush");
    setDraftCrop(null);
  }, [active, src]);

  useEffect(() => {
    if (!autoMask) {
      setMaskImage(null);
      return;
    }
    let current = true;
    const image = new Image();
    image.onload = () => { if (current) setMaskImage(image); };
    image.onerror = () => { if (current) setMaskImage(null); };
    image.src = autoMask.dataUrl;
    return () => { current = false; };
  }, [autoMask]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () => setViewportSize({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [active, src]);

  const ready = Boolean(src && imageSize.src === src && imageSize.width);
  const imageFailed = Boolean(src && failedSrc === src);
  const previewScale = Math.min(1, MASK_PREVIEW_LIMIT / Math.max(imageSize.width, imageSize.height));
  const maskWidth = ready ? Math.round(imageSize.width * previewScale) : 0;
  const maskHeight = ready ? Math.round(imageSize.height * previewScale) : 0;
  const fit = ready
    ? Math.min(viewportSize.width / imageSize.width, viewportSize.height / imageSize.height)
    : 0;
  const displayScale = fit * zoom / 100;
  const panTool = tool === "pan" || spaceHeld;
  const brushTool = tool === "brush" || tool === "eraser";
  const brushDiameter = Math.min(imageSize.width, imageSize.height) * displayScale *
    (tool === "eraser" ? eraserSize : brushSize) / 100;

  function changeZoom(nextZoom: number, anchor?: { clientX: number; clientY: number }) {
    const scroll = scrollport.current;
    const bounds = surface.current?.getBoundingClientRect();
    if (!scroll || !bounds?.width || !bounds.height || gesture.current || nextZoom === zoom) return;
    const view = scroll.getBoundingClientRect();
    const { clientX, clientY } = anchor ?? {
      clientX: view.left + scroll.clientWidth / 2,
      clientY: view.top + scroll.clientHeight / 2,
    };
    zoomAnchor.current = {
      clientX,
      clientY,
      x: (clientX - bounds.left) / bounds.width,
      y: (clientY - bounds.top) / bounds.height,
    };
    setZoom(nextZoom);
  }

  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    const scroll = scrollport.current;
    const bounds = surface.current?.getBoundingClientRect();
    if (!anchor || !scroll || !bounds) return;
    zoomAnchor.current = null;
    scroll.scrollLeft += bounds.left + anchor.x * bounds.width - anchor.clientX;
    scroll.scrollTop += bounds.top + anchor.y * bounds.height - anchor.clientY;
  }, [zoom]);

  const scrollZoom = useEffectEvent((event: WheelEvent) => {
    if (!ready || busy || !event.deltaY) return;
    event.preventDefault();
    changeZoom(Math.max(100, Math.min(1000, zoom + (event.deltaY < 0 ? 20 : -20))), event);
  });

  useEffect(() => {
    const scroll = scrollport.current;
    if (!active || !scroll) return;
    const handleWheel = (event: WheelEvent) => scrollZoom(event);
    scroll.addEventListener("wheel", handleWheel, { passive: false });
    return () => scroll.removeEventListener("wheel", handleWheel);
  }, [active, src]);

  // Resample the probability map once. Coverage and paint edits only redraw the overlay.
  const preview = useMemo(() => {
    if (!autoMask || maskImage?.src !== autoMask.dataUrl || !maskWidth || !maskHeight) return null;
    const probabilityCanvas = document.createElement("canvas");
    probabilityCanvas.width = maskWidth;
    probabilityCanvas.height = maskHeight;
    const context = probabilityCanvas.getContext("2d");
    if (!context) return null;

    const [left, top, right, bottom] = autoMask.bounds;
    const x0 = Math.round(left * maskWidth);
    const y0 = Math.round(top * maskHeight);
    const width = Math.max(1, Math.round(right * maskWidth) - x0);
    const height = Math.max(1, Math.round(bottom * maskHeight) - y0);
    context.drawImage(maskImage, x0, y0, width, height);
    const probabilities = context.getImageData(0, 0, maskWidth, maskHeight).data;
    const overlay = context.createImageData(maskWidth, maskHeight);
    for (let i = 0; i < overlay.data.length; i += 4) {
      overlay.data[i] = 120;
      overlay.data[i + 1] = 239;
      overlay.data[i + 2] = 155;
    }
    return { probabilities, overlay };
  }, [autoMask, maskImage, maskWidth, maskHeight]);

  const redrawShade = useCallback((hasSelection: boolean) => {
    if (shadeFrame.current !== null) cancelAnimationFrame(shadeFrame.current);
    shadeFrame.current = requestAnimationFrame(() => {
      shadeFrame.current = null;
      const mask = canvas.current;
      const context = shade.current?.getContext("2d");
      if (!context || !mask) return;
      context.clearRect(0, 0, mask.width, mask.height);
      if (!hasSelection) return;
      context.drawImage(mask, 0, 0);
      context.globalCompositeOperation = "source-out";
      context.fillStyle = "#000";
      context.fillRect(0, 0, mask.width, mask.height);
      context.globalCompositeOperation = "source-over";
    });
  }, []);

  useEffect(() => () => {
    if (shadeFrame.current !== null) cancelAnimationFrame(shadeFrame.current);
  }, []);

  const hasPaint = strokes.some(stroke => !stroke.erase);
  const hasMask = Boolean(autoMask || hasPaint);
  const hasPreviewSelection = Boolean(preview || hasPaint);
  const redrawMask = useCallback(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    if (preview) {
      const cutoff = Math.ceil((100 - coverage) * 255 / 100);
      for (let alpha = 3; alpha < preview.overlay.data.length; alpha += 4) {
        preview.overlay.data[alpha] = preview.probabilities[alpha] >= cutoff ? 255 : 0;
      }
      context.putImageData(preview.overlay, 0, 0);
    } else {
      context.clearRect(0, 0, maskWidth, maskHeight);
    }
    for (const stroke of strokes) drawStroke(context, stroke);
    const pending = gesture.current;
    if (pending?.kind === "stroke") drawStroke(context, pending.stroke);
    redrawShade(hasPreviewSelection || (pending?.kind === "stroke" && !pending.stroke.erase));
  }, [strokes, maskWidth, maskHeight, preview, coverage, hasPreviewSelection, redrawShade]);

  useEffect(() => {
    if (active) redrawMask();
  }, [active, redrawMask]);

  function rememberEdit(edit: MaskEdit) {
    setHistory(current => [...current, edit]);
  }

  function cancelGesture() {
    const current = gesture.current;
    gesture.current = null;
    setDraftCrop(null);
    setPanning(false);
    if (!current) return;
    const element = canvas.current;
    if (element?.hasPointerCapture(current.pointerId)) element.releasePointerCapture(current.pointerId);
    if (current.kind === "stroke") redrawMask();
    if (current.kind === "pan") scrollport.current?.scrollTo(current.left, current.top);
  }

  function selectTool(next: MaskTool) {
    cancelGesture();
    setTool(next);
  }

  function undoEdit() {
    if (gesture.current || drawingCrop) {
      selectTool("pan");
      return;
    }
    const previous = history[history.length - 1];
    if (previous) setHistory(current => current.slice(0, -1));
    if (previous?.kind === "crop") {
      onCropChange(previous.previous);
    } else if (strokes.length) {
      onStrokesChange(strokes.slice(0, -1));
    } else if (crop) {
      onCropChange(null);
    }
  }

  const handleEditorKey = useEffectEvent((event: KeyboardEvent) => {
    if (busy || event.defaultPrevented || event.isComposing || document.querySelector('[role="dialog"][data-state="open"]')) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || target.closest("textarea, input:not([type=range])"))) return;
    if (event.code === "Space" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (target instanceof HTMLElement && target.closest("button, [role=slider], input, select, a") &&
        !canvas.current?.matches(":hover")) return;
      event.preventDefault();
      if (!event.repeat && !gesture.current) setSpaceHeld(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      selectTool("pan");
    } else if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "z") {
      event.preventDefault();
      undoEdit();
    }
  });

  const releaseSpace = useEffectEvent(() => {
    setSpaceHeld(false);
    const pan = gesture.current;
    if (pan?.kind !== "pan" || !pan.temporary) return;
    gesture.current = null;
    setPanning(false);
    const element = canvas.current;
    if (element?.hasPointerCapture(pan.pointerId)) element.releasePointerCapture(pan.pointerId);
  });

  useEffect(() => {
    if (!active) return;
    const handleKey = (event: KeyboardEvent) => handleEditorKey(event);
    const handleKeyUp = (event: KeyboardEvent) => { if (event.code === "Space") releaseSpace(); };
    const handleBlur = () => releaseSpace();
    document.addEventListener("keydown", handleKey);
    document.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, [active]);

  function showBrushPreview(event: PointerEvent<HTMLCanvasElement>) {
    const marker = brushPreview.current;
    if (!marker || event.pointerType === "touch") return;
    const [x, y] = maskPoint(event);
    marker.style.left = `${x * 100}%`;
    marker.style.top = `${y * 100}%`;
    marker.hidden = false;
  }

  function hideBrushPreview() {
    if (brushPreview.current) brushPreview.current.hidden = true;
  }

  function startGesture(event: PointerEvent<HTMLCanvasElement>) {
    if (busy || (event.button !== 0 && event.button !== 1) || gesture.current) return;
    if (panTool || event.button === 1) {
      const scroll = scrollport.current;
      if (!scroll || zoom === 100) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      gesture.current = { kind: "pan", pointerId: event.pointerId, x: event.clientX, y: event.clientY,
        left: scroll.scrollLeft, top: scroll.scrollTop, temporary: spaceHeld && tool !== "pan" && event.button === 0 };
      setPanning(true);
      return;
    }
    const point = maskPoint(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    if (drawingCrop) {
      gesture.current = { kind: "crop", pointerId: event.pointerId, start: point };
      setDraftCrop(cropBetween(point, point));
      return;
    }
    const erase = tool === "eraser";
    const stroke = { width: (erase ? eraserSize : brushSize) / 100, erase, points: [point] };
    gesture.current = { kind: "stroke", pointerId: event.pointerId, stroke };
    const context = event.currentTarget.getContext("2d");
    if (context) drawStroke(context, stroke);
    redrawShade(hasPreviewSelection || !erase);
  }

  function continueGesture(event: PointerEvent<HTMLCanvasElement>) {
    showBrushPreview(event);
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (active.kind === "pan") {
      scrollport.current?.scrollTo(active.left + active.x - event.clientX, active.top + active.y - event.clientY);
      return;
    }
    const point = maskPoint(event);
    if (active.kind === "crop") {
      setDraftCrop(cropBetween(active.start, point));
      return;
    }
    const previous = active.stroke.points[active.stroke.points.length - 1];
    if (Math.hypot(point[0] - previous[0], point[1] - previous[1]) < 0.0005) return;
    active.stroke.points.push(point);
    const context = event.currentTarget.getContext("2d");
    if (context) drawStroke(context, active.stroke, [previous, point]);
    redrawShade(hasPreviewSelection || !active.stroke.erase);
  }

  function finishGesture(event: PointerEvent<HTMLCanvasElement>) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (event.type !== "pointerup") {
      cancelGesture();
      return;
    }
    gesture.current = null;
    if (active.kind === "pan") {
      setPanning(false);
      return;
    }
    if (active.kind === "stroke") {
      rememberEdit({ kind: "stroke" });
      onStrokesChange([...strokes, active.stroke]);
      return;
    }
    setDraftCrop(null);
    const bounds = cropBetween(active.start, maskPoint(event));
    const rect = event.currentTarget.getBoundingClientRect();
    if ((bounds[2] - bounds[0]) * rect.width < 6 || (bounds[3] - bounds[1]) * rect.height < 6) return;
    rememberEdit({ kind: "crop", previous: crop });
    onCropChange(bounds);
    setTool("brush");
  }


  const help = panTool && zoom > 100 ? "Drag to pan the image."
    : drawingCrop ? "Drag on the image to set the detection area."
    : autoMask ? "Skin detected. Brush or erase to refine."
    : "Detect skin or paint the areas to enhance.";
  const toolLabel = panTool ? "Pan" : { crop: "Crop", eraser: "Eraser", brush: "Brush", pan: "Pan" }[tool];
  const fullImage = !crop && !drawingCrop;
  const canUndo = drawingCrop || history.length > 0 || strokes.length > 0 || Boolean(crop);

  function useFullImage() {
    if (fullImage) return;
    if (crop) rememberEdit({ kind: "crop", previous: crop });
    onCropChange(null);
    selectTool("brush");
  }

  const settings = busy ? (
    <div className="skin-mask-settings">
      <FieldLabel>{detecting ? "Detection mode" : "Processing"}</FieldLabel>
      <p>{detecting ? "Stars Speck · CPU" : "Enhancing masked detail"}</p>
    </div>
  ) : (
    <div className="skin-mask-settings">
      <section className="skin-mask-detection" aria-label="Skin detection">
        <h3>Skin detection</h3>
        <div className="skin-mask-setting" role="group" aria-label="Detection mode">
          <FieldLabel help="Stars Speck runs locally on CPU. Detail helps with small skin regions.">Detection mode</FieldLabel>
          <div className="skin-mask-choices">
            <SecondaryButton type="button" aria-pressed={mode === "fast"} onClick={() => onModeChange("fast")}>Fast · 512 px</SecondaryButton>
            <SecondaryButton type="button" aria-pressed={mode === "detail"} onClick={() => onModeChange("detail")}>Detail · 1024 px</SecondaryButton>
          </div>
        </div>
        <div className="skin-mask-setting" role="group" aria-label="Detection area">
          <FieldLabel help="Use the whole image or draw a crop to focus detection on a smaller area.">Detection area</FieldLabel>
          <div className="skin-mask-choices">
            <SecondaryButton type="button" disabled={!ready} aria-pressed={drawingCrop}
              onClick={() => selectTool(drawingCrop ? "pan" : "crop")}><Crop aria-hidden="true" />Draw crop</SecondaryButton>
            <SecondaryButton type="button" disabled={!ready} aria-pressed={fullImage}
              onClick={useFullImage}><Maximize aria-hidden="true" />Full image</SecondaryButton>
          </div>
        </div>
        <SecondaryButton className="skin-detect-button" type="button" disabled={!ready || drawingCrop} onClick={onDetect}>
          <ScanFace aria-hidden="true" />Detect skin
        </SecondaryButton>
      </section>
      <section className="skin-mask-editing-tools" aria-label="Refine mask">
        <h3>Refine mask</h3>
        <p role="status">{help}</p>
        <fieldset className="skin-mask-size" disabled={!autoMask}>
          <span className="skin-mask-coverage-icon" title="Mask coverage. Increase to include more skin pixels." aria-hidden="true">
            <CircleDotDashed size={16} />
          </span>
          <RangeControl label="Mask coverage" help="Higher coverage includes pixels with lower skin confidence without rerunning detection." min={1} max={99} step={1} value={coverage}
            displayValue={coverage + "%"} onChange={value => onCoverageChange(Number(value))} />
        </fieldset>
        <div className="skin-mask-size">
          <MaskIconButton label="Brush" icon={Paintbrush} pressed={tool === "brush"} onClick={() => selectTool("brush")} />
          <RangeControl label="Brush size" help="Diameter of the paint brush as a percentage of the shorter image edge." min={0.5} max={25} step={0.5} value={brushSize} displayValue={brushSize + "%"}
            onChange={value => setBrushSize(Number(value))} />
        </div>
        <div className="skin-mask-size">
          <MaskIconButton label="Eraser" icon={Eraser} pressed={tool === "eraser"} onClick={() => selectTool("eraser")} />
          <RangeControl label="Eraser size" help="Diameter of the eraser as a percentage of the shorter image edge." min={0.5} max={25} step={0.5} value={eraserSize} displayValue={eraserSize + "%"}
            onChange={value => setEraserSize(Number(value))} />
        </div>
        <div className="skin-mask-tools" role="group" aria-label="Mask tools">
          <Button type="button" variant="ghost" disabled={!canUndo} onClick={undoEdit}><Undo2 aria-hidden="true" />Undo</Button>
          <Button type="button" variant="ghost" disabled={!ready} aria-pressed={tool === "pan"}
            title="Hold Space to pan temporarily" onClick={() => selectTool("pan")}><Hand aria-hidden="true" />Pan</Button>
        </div>
      </section>
      {imageFailed && <p role="alert">Could not load the source image for mask editing.</p>}
    </div>
  );

  const actions = !busy && <>
    <SecondaryButton type="button" disabled={!autoMask && !strokes.length} onClick={() => {
      cancelGesture();
      setHistory([]);
      onClear();
    }}>Clear mask</SecondaryButton>
    <Button type="button" variant="destructive" onClick={onClose}>Cancel</Button>
    <PrimaryButton type="button" disabled={!hasMask} onClick={onApply}>Enhance</PrimaryButton>
  </>;

  const previewStage = (
    <div className="skin-mask-viewport" ref={viewport}>
      {!busy && <div className="skin-mask-legend"><span aria-hidden="true" />Skin mask <small>{toolLabel}</small></div>}
      <div className="skin-mask-scroll" ref={scrollport}>
        <div className="skin-mask-surface" ref={surface}
          style={{ width: imageSize.width * displayScale, height: imageSize.height * displayScale }}>
          <img key={src} src={src} alt="Source image for skin mask editing" draggable={false}
            onLoad={event => {
              setFailedSrc("");
              setImageSize({ src, width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight });
            }}
            onError={() => setFailedSrc(src)} />
          {maskWidth > 0 && maskHeight > 0 && <>
            <canvas ref={shade} className="skin-mask-shade" width={maskWidth} height={maskHeight} hidden={Boolean(cropOutline)} aria-hidden="true" />
            <canvas ref={canvas} className="skin-mask-overlay" width={maskWidth} height={maskHeight} aria-label="Skin mask overlay"
              data-pan={panTool || undefined} data-zoomed={zoom > 100 || undefined} data-panning={panning || undefined}
              onPointerEnter={showBrushPreview} onPointerLeave={hideBrushPreview}
              onPointerDown={startGesture} onPointerMove={continueGesture} onPointerUp={finishGesture}
              onPointerCancel={finishGesture} onLostPointerCapture={finishGesture} />
            {cropOutline && <div className="skin-mask-crop-shade" style={{ clipPath: outsideCrop(cropOutline) }} aria-hidden="true" />}
            {!busy && brushTool && <div ref={brushPreview} className="skin-mask-brush-preview" data-eraser={tool === "eraser" || undefined}
              style={{ width: brushDiameter, height: brushDiameter }} hidden aria-hidden="true" />}
          </>}
          {cropOutline && (
            <div className="skin-mask-crop" aria-hidden="true" style={{
              left: (cropOutline[0] * 100) + "%", top: (cropOutline[1] * 100) + "%",
              width: ((cropOutline[2] - cropOutline[0]) * 100) + "%", height: ((cropOutline[3] - cropOutline[1]) * 100) + "%",
            }} />
          )}
        </div>
      </div>
      {ready && !busy && <div className="image-preview-controls image-comparison-controls" role="group" aria-label="Skin mask view controls">
        <RangeControl label="Skin mask zoom" help="Magnifies the image and mask together. Hold Space and drag to pan." min={100} max={1000} step={1} value={zoom}
          displayValue={`${zoom}%`} onChange={value => changeZoom(Number(value))} />
      </div>}
    </div>
  );
  return { settings, actions, preview: previewStage };
}
