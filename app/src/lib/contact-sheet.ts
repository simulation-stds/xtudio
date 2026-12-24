import { invoke } from "@tauri-apps/api/core";
import { contactSheetGrid } from "./contact-sheet-layout";

export const maxContactSheetFrames = 48;
export function validContactSheetFrameCount(count: number) {
  return Number.isInteger(count) && count >= 1 && count <= maxContactSheetFrames;
}

type ContactSheetOptions = {
  path: string;
  start: number;
  end: number;
  count: number;
  tileWidth: number;
  portraitAspect: number | null;
  outputName: string;
};

type SampledFrame = {
  time: number;
  dataUrl: string;
};

function timestamp(seconds: number) {
  const centiseconds = Math.round(seconds * 100);
  return [
    Math.floor(centiseconds / 360000),
    Math.floor(centiseconds / 6000) % 60,
    Math.floor(centiseconds / 100) % 60,
  ].map((value) => String(value).padStart(2, "0")).join(":")
    + "." + String(centiseconds % 100).padStart(2, "0");
}

export async function exportContactSheet({ path, start, end, count, tileWidth, portraitAspect, outputName }: ContactSheetOptions, signal?: AbortSignal, jobId?: string) {
  const grid = contactSheetGrid(count, tileWidth, portraitAspect);
  const portrait = portraitAspect !== null;
  const canvas = document.createElement("canvas");
  canvas.width = grid.canvasWidth;
  canvas.height = grid.canvasHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not create a canvas for the contact sheet.");

  const frames = await invoke<SampledFrame[]>("sample_contact_sheet", {
    path, start, end, count, tileWidth, portraitHeight: portrait ? grid.frameHeight : null, jobId,
  });
  signal?.throwIfAborted();

  context.fillStyle = "#101010";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.font = `${grid.fontSize}px monospace`;
  context.textAlign = "center";
  context.textBaseline = "middle";

  for (const [index, frame] of frames.entries()) {
    const image = new Image();
    image.src = frame.dataUrl;
    await image.decode();
    signal?.throwIfAborted();
    const x = grid.gap + (index % grid.columns) * (tileWidth + grid.gap);
    const y = grid.top + Math.floor(index / grid.columns) * grid.rowStep;
    if (portrait) {
      context.drawImage(image, x, y, tileWidth, grid.frameHeight);
    } else {
      const scale = Math.min(tileWidth / image.naturalWidth, grid.frameHeight / image.naturalHeight);
      const width = image.naturalWidth * scale;
      const height = image.naturalHeight * scale;
      context.fillStyle = "#000";
      context.fillRect(x, y, tileWidth, grid.frameHeight);
      context.drawImage(image, x + (tileWidth - width) / 2, y + (grid.frameHeight - height) / 2, width, height);
    }
    context.fillStyle = "#fff";
    context.fillText(timestamp(frame.time), x + tileWidth / 2, y + grid.frameHeight + grid.labelOffset);
  }

  const dataUrl = canvas.toDataURL("image/png");
  if (dataUrl === "data:,") throw new Error("The contact sheet is too large. Choose a smaller tile resolution or fewer frames.");
  const stem = outputName.trim().replace(/\.[^./\\]+$/, "") || "contact-sheet";
  return invoke<{ outputPath: string; log: string }>("save_data_url_to_downloads", {
    tool: "contact-sheet",
    outputName: `${stem}.png`,
    dataUrl,
  });
}
