export const flashVsrScales = [
  { value: "1", label: "1× Restore" },
  { value: "2", label: "2×" },
  { value: "3", label: "3×" },
  { value: "4", label: "4×" },
  { value: "custom", label: "Custom" },
];

export const maxFlashVsrDimension = 8192;

export function flashVsrOutputSize(
  source: { width: number; height: number; rotation?: number } | null,
  scale: string,
  customWidth: string,
  customHeight: string,
) {
  if (!source) return null;
  const rotated = Math.abs(source.rotation ?? 0) % 180 === 90;
  const factor = Number(scale);
  if (scale !== "custom" && ![1, 2, 3, 4].includes(factor)) return null;
  const width = scale === "custom" ? Number(customWidth) : (rotated ? source.height : source.width) * factor;
  const height = scale === "custom" ? Number(customHeight) : (rotated ? source.width : source.height) * factor;
  if (![width, height].every(value => Number.isSafeInteger(value) && value >= 1 && value <= maxFlashVsrDimension)) return null;
  return { width, height };
}
