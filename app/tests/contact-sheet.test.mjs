import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/contact-sheet-layout.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const { contactSheetAspect, contactSheetGrid, contactSheetResolutions } =
  await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

const tall = { width: 1920, height: 3330 };
const wide = { width: 1920, height: 1080 };

test("Auto uses display dimensions, including both directions of rotation and non-square pixels", () => {
  assert.equal(contactSheetAspect(tall, "auto"), 64 / 111);
  assert.equal(contactSheetAspect(wide, "auto"), null);
  assert.equal(contactSheetAspect({ width: 720, height: 720 }, "auto"), null);
  for (const rotation of [90, -90, 270, -270]) {
    assert.equal(contactSheetAspect({ ...wide, rotation }, "auto"), 9 / 16);
    assert.equal(contactSheetAspect({ ...tall, rotation }, "auto"), null);
  }
  assert.equal(contactSheetAspect({ ...tall, rotation: 180 }, "auto"), 64 / 111);
  assert.equal(contactSheetAspect({ ...wide, displayAspectRatio: 3 / 4 }, "auto"), 3 / 4);
  assert.equal(contactSheetAspect({ ...wide, displayAspectRatio: 3 / 4, rotation: 90 }, "auto"), null);
});

test("Manual layout choices preserve the full source aspect or select the existing 16:9 layout", () => {
  assert.equal(contactSheetAspect(tall, "landscape"), null);
  assert.equal(contactSheetAspect(wide, "portrait"), 16 / 9);
  assert.equal(contactSheetAspect({ width: 480, height: 480 }, "portrait"), 1);
  assert.equal(contactSheetAspect(null, "auto"), null);
  assert.deepEqual(contactSheetResolutions(null).map(option => option.label),
    ["Compact (320 × 180)", "Medium (480 × 270)", "High (640 × 360)"]);
});

test("Portrait resolution labels match the sampled dimensions at every existing width", () => {
  const aspect = contactSheetAspect(tall, "auto");
  assert.deepEqual(contactSheetResolutions(aspect).map(option => option.label),
    ["Compact (320 × 555)", "Medium (480 × 833)", "High (640 × 1110)"]);
  for (const { value, label } of contactSheetResolutions(aspect)) {
    const grid = contactSheetGrid(24, Number(value), aspect);
    assert.ok(label.includes(`${value} × ${grid.frameHeight}`));
    assert.deepEqual([grid.columns, grid.rows], [4, 6]);
  }
});

test("Portrait matches the reference proportions and fills partial rows from the left", () => {
  const grid = contactSheetGrid(24, 208, 208 / 360);
  assert.deepEqual([grid.canvasWidth, grid.canvasHeight, grid.gap, grid.rowStep], [912, 2428, 16, 402]);
  for (const [count, columns, rows] of [[1, 1, 1], [2, 2, 1], [3, 3, 1], [4, 4, 1], [5, 4, 2], [23, 4, 6], [48, 4, 12]]) {
    const sheet = contactSheetGrid(count, 640, 64 / 111);
    assert.deepEqual([sheet.columns, sheet.rows], [columns, rows]);
  }
});

test("Landscape keeps the original column formula, 16:9 cells, gutters and timestamps", () => {
  for (const width of [320, 480, 640]) {
    for (let count = 1; count <= 48; count++) {
      const grid = contactSheetGrid(count, width, null);
      const columns = Math.min(count, Math.ceil(Math.sqrt(count * 4 / 3)));
      const gap = width / 40;
      const label = width * 30 / 320;
      const step = width * 9 / 16 + label + gap;
      assert.deepEqual([grid.columns, grid.canvasWidth, grid.canvasHeight, grid.labelOffset, grid.fontSize],
        [columns, columns * (width + gap) + gap, Math.ceil(count / columns) * step + gap, label / 2, width / 20]);
    }
  }
});
