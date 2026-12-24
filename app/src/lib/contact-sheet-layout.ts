export const contactSheetLayouts = [
  { value: "auto", label: "Auto" },
  { value: "portrait", label: "Portrait" },
  { value: "landscape", label: "Landscape" },
];

const resolutions = [
  { width: 320, name: "Compact" },
  { width: 480, name: "Medium" },
  { width: 640, name: "High" },
];

type VideoDimensions = {
  width: number;
  height: number;
  rotation?: number;
  displayAspectRatio?: number | null;
};

export function contactSheetAspect(source: VideoDimensions | null, layout: string) {
  if (!source || layout === "landscape") return null;
  const aspect = source.displayAspectRatio ?? source.width / source.height;
  if (!Number.isFinite(aspect) || aspect <= 0) return null;
  const rotated = Math.abs(source.rotation ?? 0) % 180 === 90;
  const displayAspect = rotated ? 1 / aspect : aspect;
  return layout === "portrait" || displayAspect < 1 ? displayAspect : null;
}

function frameHeight(width: number, portraitAspect: number | null) {
  return portraitAspect === null ? width * 9 / 16 : Math.max(1, Math.round(width / portraitAspect));
}

export function contactSheetResolutions(portraitAspect: number | null) {
  return resolutions.map(({ width, name }) => ({
    value: String(width),
    label: `${name} (${width} × ${frameHeight(width, portraitAspect)})`,
  }));
}

export function contactSheetGrid(count: number, width: number, portraitAspect: number | null) {
  const portrait = portraitAspect !== null;
  const columns = Math.min(count, portrait ? 4 : Math.ceil(Math.sqrt(count * 4 / 3)));
  const rows = Math.ceil(count / columns);
  const height = frameHeight(width, portraitAspect);
  // The reference uses 208 px frames, 16 px gutters and a 42 px caption strip.
  const scale = width / 208;
  const gap = portrait ? Math.round(16 * scale) : Math.round(width * 8 / 320);
  const top = portrait ? Math.round(14 * scale) : gap;
  const rowSpacing = portrait ? Math.round(42 * scale) : Math.round(width * 30 / 320) + gap;
  const labelOffset = portrait ? Math.round(18.5 * scale) : (rowSpacing - gap) / 2;
  const fontSize = portrait ? Math.round(18 * scale) : Math.round(width * 16 / 320);
  return {
    columns, rows, frameHeight: height, gap, top, labelOffset, fontSize,
    rowStep: height + rowSpacing,
    canvasWidth: columns * (width + gap) + gap,
    canvasHeight: rows * (height + rowSpacing) + gap,
  };
}
