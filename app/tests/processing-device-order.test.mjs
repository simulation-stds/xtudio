import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/model-devices.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext },
});
const { processingDevices, processingDeviceOrder, nextDeviceInOrder, backendDevice, whisperxDeviceOrder } =
  await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

const cuda = [{ id: "GPU-rtx", name: "RTX 4070" }];
const vulkan = [{ id: "0", name: "RTX 4070" }, { id: "1", name: "Radeon 780M" }, { id: "2", name: "llvmpipe" }];
const rows = processingDevices(vulkan, cuda, "AMD Ryzen");

test("canonicalizes an older Vulkan preference and labels CPU and software Vulkan", () => {
  const order = processingDeviceOrder({ preferredModelDevice: "0", processingDevicePriority: [] }, rows);
  assert.deepEqual(order, ["GPU-rtx", "1", "", "2"]);
  assert.equal(rows.find(row => row.id === "").name, "AMD Ryzen");
  assert.equal(rows.find(row => row.id === "2").runtime, "Software Vulkan");
});

test("reordering keeps the priority of disconnected devices available for later", () => {
  const order = ["GPU-rtx", "GPU-unplugged", "1", "", "2"];
  assert.deepEqual(nextDeviceInOrder(order, rows, "1", -1), ["1", "GPU-unplugged", "GPU-rtx", "", "2"]);
  assert.deepEqual(nextDeviceInOrder(order, rows, "2", 1), order);
});

test("uses the highest compatible processing device and preserves CPU for compatible tools", () => {
  const order = ["1", "", "GPU-rtx", "2"];
  assert.equal(backendDevice(order, rows, "vulkan"), "1");
  assert.equal(backendDevice(order, rows, "cuda"), "GPU-rtx");
  assert.equal(backendDevice(order, rows, "cuda", true), "-1");
  assert.deepEqual(whisperxDeviceOrder(order, rows), ["", "GPU-rtx"]);
});
