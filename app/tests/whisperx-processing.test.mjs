import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/whisperx-processing.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext },
});
const { isWhisperxDeviceFailure, recordWhisperxTime, whisperxChoices, whisperxTimingKey } =
  await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

const ready = { installed: true, speakerModelReady: true, gpuAvailable: true };
const rtx = { id: "GPU-rtx", name: "RTX 4070", freeMemoryMib: 6000 };
const secondary = { id: "GPU-other", name: "Secondary GPU", freeMemoryMib: 8000 };

test("honors the preferred NVIDIA device with CPU fallback", () => {
  const choices = whisperxChoices("transcription", [rtx.id, "", secondary.id],
    { cpu: ready, cuda: ready }, [secondary, rtx]);
  assert.deepEqual(choices.map(choice => [choice.device, choice.cudaDevice]),
    [["cuda", rtx.id], ["cpu", undefined], ["cuda", secondary.id]]);
});

test("CPU transcription can use NVIDIA-only speaker verification", () => {
  const status = { cpu: { ...ready, speakerModelReady: false }, cuda: ready };
  assert.equal(whisperxChoices("transcription", ["", rtx.id], status, [rtx])[0].device, "cpu");
  assert.deepEqual(whisperxChoices("speakers", ["", rtx.id], status, [rtx]), [
    { device: "cuda", cudaDevice: rtx.id, label: rtx.name },
  ]);
});

test("low GPU memory falls back to CPU without selecting an unverified speaker runtime", () => {
  const busy = { ...rtx, freeMemoryMib: 800 };
  assert.deepEqual(whisperxChoices("speakers", [rtx.id, ""], { cpu: ready, cuda: ready }, [busy]),
    [{ device: "cpu", label: "CPU" }]);
  assert.deepEqual(whisperxChoices("speakers", [rtx.id, ""],
    { cpu: { ...ready, speakerModelReady: false }, cuda: ready }, [busy]), []);
});

test("only recoverable device errors and empty speaker detection can retry", () => {
  assert.equal(isWhisperxDeviceFailure("CUDA error: out of memory"), true);
  assert.equal(isWhisperxDeviceFailure("NVIDIA GPU unavailable. Update the GPU driver or set up CPU mode."), true);
  assert.equal(isWhisperxDeviceFailure("Library libcublas.so.12 cannot be loaded."), true);
  assert.equal(isWhisperxDeviceFailure("No speakers were detected."), true);
  assert.equal(isWhisperxDeviceFailure("Transcription cancelled. CUDA error"), false);
  assert.equal(isWhisperxDeviceFailure("Source media is unavailable."), false);
});

test("Auto starts with an eligible GPU and only compares timings for the same stage and clip length", () => {
  const handles = {
    cpu: { installed: true, speakerModelReady: true, gpuAvailable: false },
    cuda: { installed: true, speakerModelReady: true, gpuAvailable: true },
  };
  const gpu = { id: "GPU-rtx", name: "RTX", freeMemoryMib: 6000 };
  const stage = "speakers";
  const duration = 30;
  const cpuFirst = [""];
  const cpuKey = whisperxTimingKey(stage, duration);
  const gpuKey = whisperxTimingKey(stage, duration, gpu.id);
  const timings = recordWhisperxTime(recordWhisperxTime({}, cpuKey, 8, duration), gpuKey, 13, duration);
  const select = (devices, length, history) => whisperxChoices(stage, cpuFirst, handles, devices, { duration: length, timings: history });

  assert.deepEqual(select([gpu], duration, {}).map(choice => choice.device), ["cuda", "cpu"]);
  assert.deepEqual(select([gpu], duration, timings).map(choice => choice.device), ["cpu", "cuda"]);
  assert.equal(select([gpu], 600, timings)[0].device, "cuda");
  assert.deepEqual(select([{ ...gpu, freeMemoryMib: 1024 }], 600, timings).map(choice => choice.device), ["cpu"]);
  assert.equal(whisperxChoices(stage, cpuFirst, handles, [gpu])[0].device, "cpu");
});
