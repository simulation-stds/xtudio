import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function loadCommonJs(path, resolve) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  new Function("require", "exports", outputText)(resolve, exports);
  return exports;
}

async function createLog() {
  const states = [];
  const setters = [];
  const react = {
    useCallback: (callback) => callback,
    useState(initial) {
      const index = states.length;
      const resolved = typeof initial === "function" ? initial() : initial;
      states.push(resolved);
      setters.push((value) => {
        states[index] = typeof value === "function" ? value(states[index]) : value;
      });
      return [resolved, setters[index]];
    },
  };
  const helpers = await loadCommonJs("../src/lib/job-log.ts");
  const { useLog } = await loadCommonJs("../src/hooks/use-log.ts", (name) => {
    if (name === "react") return react;
    assert.equal(name, "@/lib/job-log");
    return helpers;
  });
  const { appendLog } = useLog();
  return { appendLog, notification: () => states[1], entries: () => states[0], ...helpers };
}

test("audio success survives subsequent project and waveform log messages", async () => {
  const log = await createLog();
  for (const message of [
    "Audio complete: Dialogue.wav",
    "Audio complete: Music.wav",
    "Audio complete: Effects.wav",
    "Audio project saved: sample.audio-project.json",
    "Waveform ready.",
  ]) log.appendLog(message);
  assert.deepEqual(log.notification(), { id: 3, outcome: "success" });
});

test("every completed run triggers a new event, including repeated paths and failures", async () => {
  const log = await createLog();
  log.appendLog("Audio complete: Clean Voice.wav");
  log.appendLog("Audio complete: Clean Voice.wav");
  assert.deepEqual(log.notification(), { id: 2, outcome: "success" });
  log.appendLog("Audio failed: FFmpeg exited");
  log.appendLog("Waveform ready.");
  assert.deepEqual(log.notification(), { id: 3, outcome: "failure" });
});

test("video completion and failure keep using the shared notifications", async () => {
  const log = await createLog();
  log.appendLog("Done: video.mp4");
  assert.deepEqual(log.notification(), { id: 1, outcome: "success" });
  log.appendLog("Job failed: encoder error");
  assert.deepEqual(log.notification(), { id: 2, outcome: "failure" });
  log.appendLog("Audio load failed: unsupported input");
  assert.deepEqual(log.notification(), { id: 2, outcome: "failure" });
});

test("terminal preserves milestones and condenses only consecutive progress for the same job and phase", async () => {
  const log = await createLog();
  const progress = { stage: "OmniVoice Q8", jobId: "job-a", step: "Synthesizing" };
  log.appendProgressLog(log.appendLog, { ...progress, message: "[MaskGIT-Step] 14/32" });
  log.appendProgressLog(log.appendLog, { ...progress, message: "[MaskGIT-Step] 15/32" });
  log.appendProgressLog(log.appendLog, { ...progress, jobId: "job-b", message: "[MaskGIT-Step] 2/32" });
  log.appendProgressLog(log.appendLog, { ...progress, message: "[MaskGIT-Step] 16/32" });
  log.appendProgressLog(log.appendLog, { ...progress, message: "xFormers unavailable", step: "PyTorch fallback" });
  log.appendLog("interview.wav", { operationId: "job-b", kind: "saved" });
  assert.deepEqual(log.entries().slice(1).map(({ kind, operationId, condensed }) => [kind, operationId, condensed]), [
    ["progress", "job-a", 1], ["progress", "job-b", 0], ["progress", "job-a", 0],
    ["warning", "job-a", 0], ["saved", "job-b", 0],
  ]);
  assert.match(log.entries()[1].message, /15\/32/);
  assert.ok(log.entries().every(entry => Number.isFinite(entry.time)));
});

test("worker messages cannot trigger job sounds and typed outcomes can", async () => {
  const log = await createLog();
  log.appendProgressLog(log.appendLog, { stage: "Encoder", message: "Done: internal pass" });
  assert.equal(log.notification(), null);
  log.appendLog("/exports/example.mp4", { kind: "saved", notify: "success" });
  assert.deepEqual(log.notification(), { id: 1, outcome: "success" });
  log.appendLog("Permission denied\r\nDetails", { kind: "error", notify: "failure" });
  assert.equal(log.entries().at(-1).message, "Permission denied\nDetails");
  assert.deepEqual(log.notification(), { id: 2, outcome: "failure" });
});

test("a returned worker tail omits lines already streamed for the same operation", async () => {
  const log = await createLog();
  log.appendLog("encoder started", { kind: "detail", operationId: "a" });
  log.appendLog("unrelated line", { kind: "detail", operationId: "b" });
  log.appendLog("encoder started\nunrelated line\nencoder stats", { kind: "detail", operationId: "a" });
  assert.equal(log.entries().at(-1).message, "unrelated line\nencoder stats");
});
