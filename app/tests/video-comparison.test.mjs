import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const { outputText } = ts.transpileModule(await readFile(new URL('../src/lib/video-comparison.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
const { attachVideoComparison, stepVideoFrame } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
class Video extends EventTarget {
  currentTime = 0; duration = 20; playbackRate = 1; readyState = 4; paused = true; seeking = false; ended = false; muted = false;
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  emit(event) { this.dispatchEvent(new Event(event)); }
}
function pair() {
  const result = new Video(), source = new Video();
  const frames = new Map(); let next = 0;
  const stop = attachVideoComparison(result, source, { sourceStart: 5, sourceFps: 24,
    requestFrame: callback => { frames.set(++next, callback); return next; }, cancelFrame: id => frames.delete(id) });
  const tick = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback(0)); };
  return { result, source, frames, stop, tick };
}
test('trimmed comparison follows the output clock through play, slow motion, seeks and looping', () => {
  const { result, source, tick, stop } = pair();
  assert.equal(source.currentTime, 5); assert.equal(source.muted, true);
  result.play(); result.emit('play'); assert.equal(source.paused, false);
  result.playbackRate = .25; result.emit('ratechange'); assert.equal(source.playbackRate, .25);
  result.currentTime = 2; tick(); assert.equal(source.currentTime, 7);
  result.seeking = true; result.emit('seeking'); assert.equal(source.paused, true);
  result.currentTime = 3; result.seeking = false; result.emit('seeked'); assert.equal(source.currentTime, 8);
  result.currentTime = 0; tick(); assert.equal(source.currentTime, 5);
  result.pause(); result.emit('pause'); assert.equal(source.paused, true); stop();
});
test('paused sub-frame seeks are aligned exactly and buffering pauses the original', () => {
  const { result, source, stop } = pair();
  result.currentTime = 1 / 120; result.emit('seeked'); assert.equal(source.currentTime, 5 + 1 / 120);
  result.play(); result.emit('playing'); result.emit('waiting'); assert.equal(source.paused, true);
  result.emit('canplay'); assert.equal(source.paused, false);
  result.currentTime = 30; result.emit('seeked'); assert.equal(source.currentTime, source.duration); stop();
});
test('closing a comparison stops its media and removes animation and event handlers', () => {
  const { result, source, frames, stop, tick } = pair(); result.play(); result.emit('play');
  assert.equal(frames.size, 1); stop(); assert.equal(frames.size, 0); assert.equal(source.paused, true);
  const time = source.currentTime; result.currentTime = 3; result.emit('seeked'); tick(); assert.equal(source.currentTime, time);
});
test('frame stepping uses the interpolated grid, handles fractional fps and clamps both ends', () => {
  assert.equal(stepVideoFrame(0, -1, 60, 2), 0);
  assert.equal(stepVideoFrame(0, 1, 60, 2), 1 / 60);
  assert.equal(stepVideoFrame(1 / 60, 1, 60, 2), 2 / 60);
  assert.equal(stepVideoFrame(2, 1, 60, 2), 119 / 60);
  assert.equal(stepVideoFrame(.541666, -1, 24, 2), .5);
  assert.equal(stepVideoFrame(.541666, 1, 24, 2), 14 / 24);
  assert.equal(stepVideoFrame(10 / 59.94, -1, 59.94, 2), 9 / 59.94);
  assert.equal(stepVideoFrame(0, 1, 0, 2), 0);
});
