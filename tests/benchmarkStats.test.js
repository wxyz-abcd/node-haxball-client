import test from 'node:test';
import assert from 'node:assert/strict';
import { percentile, distribution, summarizeRun, compareGroups, getMetric } from '../src/features/game/benchmarkStats.js';

test('percentile interpolates between ranks', () => {
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([5], 99), 5);
  assert.equal(percentile([0, 10], 50), 5);
  assert.equal(percentile([1, 2, 3, 4, 5], 100), 5);
});

test('distribution does not depend on input order', () => {
  const d = distribution([3, 1, 2]);
  assert.deepEqual([d.min, d.p50, d.max, d.mean, d.count], [1, 2, 3, 2, 3]);
  assert.equal(distribution([]), null);
});

function steadyRun({ frameMs = 10, frames = 600, renderMs = 1, sendDelay = 0, spikeAt = null } = {}) {
  const raw = { durationMs: frames * frameMs, frames: [], inputs: [], longTasks: [], heapSamples: [], cpu: { userMs: 1500, systemMs: 300 } };
  let t = 0;
  for (let i = 0; i < frames; i++) {
    t += i === spikeAt ? 80 : frameMs;
    raw.frames.push({ start: t - renderMs, end: t });
    raw.heapSamples.push(10e6 + (i % 100) * 20000); // grows, then a GC every 100 frames
  }
  for (let i = 10; i < frames; i += 10) {
    const frameEnd = raw.frames[i].end;
    raw.inputs.push({ t: frameEnd - 5, sent: frameEnd - 5 + sendDelay, frame: frameEnd });
  }
  return raw;
}

test('summarizeRun reports pacing, render cost, input latency and GC', () => {
  const s = summarizeRun(steadyRun({ spikeAt: 300 }));
  assert.equal(s.frameInterval.p50, 10);
  assert.equal(s.frameInterval.max, 80);
  assert.equal(s.hitches, 1);
  assert.ok(s.stuttersPerMin > 0);
  assert.equal(s.renderCpu.p50, 1);
  assert.equal(s.inputSendDelay.p50, 0);
  assert.equal(s.inputToFrame.p50, 5);
  assert.equal(s.inputsLost, 0);
  assert.equal(s.cpuPercent, 30);
  assert.equal(Math.round(s.heap.gcPerMin), 50); // 5 GCs in 6 seconds
});

test('summarizeRun skips heap stats when the heap value never changes', () => {
  const raw = steadyRun();
  raw.heapSamples = raw.heapSamples.map(() => 1);
  assert.equal(summarizeRun(raw).heap, null);
});

test('summarizeRun ignores frames whose start was not captured for render cost', () => {
  const raw = steadyRun();
  raw.frames = raw.frames.map((f) => ({ ...f, start: null }));
  const s = summarizeRun(raw);
  assert.equal(s.renderCpu, null);
  assert.equal(s.frameInterval.p50, 10);
});

const report = (raw, settings = { targetFPS: 80 }) => ({ version: 1, meta: { settings }, summary: summarizeRun(raw) });

test('compareGroups flags real improvements and regressions', () => {
  const base = [report(steadyRun({ sendDelay: 8, renderMs: 2 }))];
  const candidate = [report(steadyRun({ sendDelay: 0, renderMs: 1, frameMs: 12 }))];
  const { rows, mismatches } = compareGroups(base, candidate);
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(byKey['inputSendDelay.p50'].verdict, 'better');
  assert.equal(byKey['renderCpu.p50'].verdict, 'better');
  assert.equal(byKey['fps'].verdict, 'worse');
  assert.equal(byKey['longTasks.count'].verdict, 'same');
  assert.deepEqual(mismatches, []);
});

test('compareGroups treats overlapping run ranges as noise and reports setting mismatches', () => {
  const base = [report(steadyRun({ frameMs: 10 })), report(steadyRun({ frameMs: 12 }))];
  const candidate = [report(steadyRun({ frameMs: 11 }), { targetFPS: 144 }), report(steadyRun({ frameMs: 13 }), { targetFPS: 144 })];
  const { rows, mismatches } = compareGroups(base, candidate);
  assert.equal(rows.find((r) => r.key === 'frameInterval.p50').verdict, 'same');
  assert.deepEqual(mismatches, [{ key: 'targetFPS', values: [80, 144] }]);
});

test('getMetric reads nested values and tolerates missing ones', () => {
  assert.equal(getMetric({ a: { b: 2 } }, 'a.b'), 2);
  assert.equal(getMetric({ a: null }, 'a.b'), null);
  assert.equal(getMetric({ a: { b: NaN } }, 'a.b'), null);
});

test('summarizeRun measures key -> player reaction and counts missed reactions', () => {
  const raw = steadyRun();
  raw.reactions = [{ t: 100, reacted: 130 }, { t: 200, reacted: 220 }, { t: 300, reacted: null }];
  const s = summarizeRun(raw);
  assert.equal(s.inputToReaction.p50, 25);
  assert.equal(s.inputToReaction.max, 30);
  assert.equal(s.reactionsMissed, 1);
});
