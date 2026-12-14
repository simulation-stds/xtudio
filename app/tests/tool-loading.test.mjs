import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function load(name) {
  const source = await readFile(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}
const { ToolCheckCache } = await load("tool-check-cache");
const { actionTools, settingsTools } = await load("tool-loading");

test("idle startup and browser-only image tools do not probe native runtimes", () => {
  assert.deepEqual(actionTools("video", "trim_mp4", false), []);
  assert.deepEqual(actionTools("image", "dither", false), []);
  assert.deepEqual(actionTools("image", "palette", false), []);
  assert.deepEqual(settingsTools("general", "folders"), []);
});
test("actions request only their dependencies", () => {
  assert.deepEqual(actionTools("video", "trim_mp4", true), ["ffmpeg", "ffprobe"]);
  assert.deepEqual(actionTools("video", "wan21_generate", false), ["wan21", "cudaDevices", "devices"]);
  assert.deepEqual(actionTools("image", "flux2", false), ["flux2", "cudaDevices", "devices"]);
  assert.deepEqual(actionTools("image", "vosr", false), ["vosr"]);
  assert.deepEqual(actionTools("image", "compress", false, "avif"), ["imagemagick", "libavif"]);
  assert.deepEqual(actionTools("video", "choose_upscale", true), ["ffmpeg", "ffprobe", "realesrgan", "flashvsr", "devices", "cudaDevices"]);
  assert.deepEqual(actionTools("video", "flashvsr_upscale", true), ["ffmpeg", "ffprobe", "flashvsr", "cudaDevices"]);
  assert.deepEqual(settingsTools("video", "editing"), ["realesrgan", "rife", "flashvsr"]);
  assert.deepEqual(settingsTools("must", "runtimes"), ["git", "conda"]);
  assert.deepEqual(settingsTools("must", "runtimes", true), ["git", "conda", "windowsDeveloperMode"]);
  assert.deepEqual(settingsTools("image", "generative"), ["flux2"]);
  assert.deepEqual(settingsTools("general", "devices"), ["devices", "cudaDevices", "cpuDevice"]);
  assert.deepEqual(settingsTools("audio", ""), ["devices", "cudaDevices"]);
  assert.deepEqual(settingsTools("image", "editing"), ["vosr", "oxipng", "libavif", "libwebp", "mozjpeg"]);
});
test("concurrent requests and revisits share one successful probe", async () => {
  const cache = new ToolCheckCache();
  let calls = 0;
  const probe = async () => { calls++; };
  await Promise.all([cache.run("flux2", probe), cache.run("flux2", probe)]);
  await cache.run("flux2", probe);
  assert.equal(calls, 1);
  assert.deepEqual(cache.keys(), ["flux2"]);
});
test("failed probes can be retried", async () => {
  const cache = new ToolCheckCache();
  await assert.rejects(cache.run("rife", async () => { throw new Error("probe failed"); }));
  let calls = 0;
  await cache.run("rife", async () => { calls++; });
  assert.equal(calls, 1);
});
test("mutation refresh waits for old results and deduplicates concurrent refreshes", async () => {
  const cache = new ToolCheckCache();
  let release;
  const events = [];
  const initial = cache.run("supir", async () => {
    await new Promise(resolve => { release = resolve; });
    events.push("old");
  });
  await Promise.resolve();
  const refresh = () => cache.run("supir", async () => { events.push("new"); }, true);
  const a = refresh(); const b = refresh();
  release();
  await Promise.all([initial, a, b]);
  assert.deepEqual(events, ["old", "new"]);
});
test("refreshing one tool keeps unrelated results cached", async () => {
  const cache = new ToolCheckCache();
  let flux = 0;
  await cache.run("flux2", async () => { flux++; });
  await cache.run("rife", async () => {});
  await cache.run("rife", async () => {}, true);
  await cache.run("flux2", async () => { flux++; });
  assert.equal(flux, 1);
});

test("VOSR offers only CUDA device identifiers, without Vulkan favourites or guessed devices", async () => {
  const { vosrDeviceOptions } = await load("vosr-devices");
  assert.deepEqual(vosrDeviceOptions([]), [{ value: "", label: "Auto" }]);
  const id = "GPU-8c4fc32f-55b8-cba4-b97b-195ae9820734";
  assert.deepEqual(vosrDeviceOptions([{ id, name: "RTX 4070" }]), [
    { value: "", label: "Auto" }, { value: id, label: "RTX 4070" },
  ]);
});

test("CUDA preferences never reuse Vulkan ordinals or guess between identical GPUs", async () => {
  const { cudaPreference, vulkanPreference, cudaDeviceOptions, resolveModelDevice } = await load("model-devices");
  const cuda = [{ id: "GPU-rtx", name: "NVIDIA GeForce RTX 4070" }];
  const vulkan = [{ id: "0", name: "AMD Radeon" }, { id: "1", name: cuda[0].name }];

  assert.equal(cudaPreference("1", vulkan, cuda), "GPU-rtx");
  assert.equal(cudaPreference("0", vulkan, cuda), "");
  assert.equal(cudaPreference("GPU-rtx", [], cuda), "GPU-rtx");
  assert.equal(vulkanPreference("GPU-rtx", vulkan, cuda), "1");
  assert.equal(cudaPreference("1", vulkan, [...cuda, { ...cuda[0], id: "GPU-another" }]), "");
  assert.equal(vulkanPreference("GPU-rtx", [...vulkan, { ...vulkan[1], id: "2" }], cuda), "");
  assert.equal(resolveModelDevice("favorite", cudaPreference("1", vulkan, cuda)), "GPU-rtx");
  assert.deepEqual(cudaDeviceOptions(cuda, "GPU-rtx").map(option => option.value), ["", "favorite", "GPU-rtx"]);
});

test("FlashVSR reports exact preset and custom dimensions", async () => {
  const { flashVsrOutputSize, flashVsrScales } = await load("flashvsr");
  const source = { width: 1708, height: 960 };
  assert.deepEqual(flashVsrScales.map(option => option.value), ["1", "2", "3", "4", "custom"]);
  for (const factor of [1, 2, 3, 4]) {
    assert.deepEqual(flashVsrOutputSize(source, String(factor), "", ""), {
      width: 1708 * factor, height: 960 * factor,
    });
  }
  assert.deepEqual(flashVsrOutputSize({ ...source, rotation: -90 }, "2", "", ""), { width: 1920, height: 3416 });
  assert.deepEqual(flashVsrOutputSize(source, "custom", "255", "447"), { width: 255, height: 447 });
  for (const width of ["", "0", "127.5", "8193"]) {
    assert.equal(flashVsrOutputSize(source, "custom", width, "447"), null);
  }
  assert.equal(flashVsrOutputSize(null, "4", "", ""), null);
});
