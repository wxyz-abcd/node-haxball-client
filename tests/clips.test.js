import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { patchAddonPrototypes, evaluateAddon } from '../src/features/plugins/addons.js';

const require = createRequire(import.meta.url);
const API = require('node-haxball')();
patchAddonPrototypes(API);
const { Room, Replay } = API;

const Clips = evaluateAddon(readFileSync('public/addons/plugins/clips.js', 'utf8'), 'clips.js', require);
const discs = (state) => state.gameState.physicsState.discs.map((d) => [d.pos.x, d.pos.y]);

// Plays a replay in a fresh sandbox and returns the final disc positions.
function playReplay(bytes) {
  const data = Replay.readAll(bytes);
  const sb = Room.sandbox({}, {});
  sb.setSimulationSpeed(0);
  sb.useSnapshot(data.roomData);
  let i = 0;
  for (let f = 0; f < data.totalFrames; f++) {
    while (i < data.events.length && data.events[i].frameNo <= f) sb.applyEvent(data.events[i++]);
    sb.runSteps(1);
  }
  const result = { frames: data.totalFrames, discs: discs(sb.state) };
  sb.destroy();
  return result;
}

const maxError = (a, b) => Math.max(...a.flatMap((p, k) => [Math.abs(p[0] - b[k][0]), Math.abs(p[1] - b[k][1])]));

// Runs the sandbox in fast motion, calling onTick(frame) about every 2ms, until it returns true.
function runUntil(sb, onTick) {
  return new Promise((resolve, reject) => {
    const iv = setInterval(() => {
      try {
        if (onTick(sb.currentFrameNo)) {
          clearInterval(iv);
          resolve();
        }
      } catch (e) {
        clearInterval(iv);
        reject(e);
      }
    }, 2);
  });
}

test('clips and the Rec button replay exactly what happened, then the room gets its recorder back', async () => {
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sb = Room.sandbox({}, {});
  try {
    sb.playerJoin(1, 'a', 'tr', '', 'c1', 'x');
    sb.playerJoin(2, 'b', 'tr', '', 'c2', 'y');
    sb.setPlayerTeam(1, 1, 0);
    sb.setPlayerTeam(2, 2, 0);
    sb.startGame(0);
    const originalStart = sb.startRecording;

    const clips = new Clips(API);
    Object.defineProperty(clips, 'room', { value: sb });
    clips.clipSeconds = 5; // 300 frames
    clips.active = true;
    clips.initialize();
    assert.equal(sb.isRecording(), false, 'the background buffer is not a manual recording');

    sb.setSimulationSpeed(30);
    let manualStart = null;
    await runUntil(sb, (frame) => {
      if (rnd() < 0.5) sb.playerInput((rnd() * 32) | 0, 1 + ((rnd() * 2) | 0));
      clips.onGameTick();
      if (manualStart == null && frame >= 200) {
        assert.equal(sb.startRecording(), true);
        assert.equal(sb.startRecording(), false, 'only one manual recording at a time');
        manualStart = sb.currentFrameNo;
      }
      return frame >= 1300;
    });
    sb.setSimulationSpeed(0);
    const live = discs(sb.state);
    const endFrame = sb.currentFrameNo;

    assert.equal(sb.isRecording(), true);
    const manual = playReplay(sb.stopRecording());
    assert.equal(sb.isRecording(), false);
    assert.equal(manual.frames, endFrame - manualStart);
    assert.equal(maxError(manual.discs, live), 0, 'the manual recording ends in the live state');

    const clip = playReplay(clips.buildClip());
    assert.equal(clip.frames, 300);
    assert.equal(maxError(clip.discs, live), 0, 'the clip ends in the live state');

    clips.active = false;
    clips.onPluginActiveChange(clips);
    assert.equal(sb.startRecording, originalStart, 'the original recorder is restored');
    assert.equal(sb.isRecording(), false);
    assert.equal(clips.buildClip(), null);
    clips.finalize();
  } finally {
    sb.destroy();
  }
});

test('a recording started before the plugin is kept as the start of the manual recording', async () => {
  const sb = Room.sandbox({}, {});
  try {
    sb.playerJoin(1, 'a', 'tr', '', 'c1', 'x');
    sb.setPlayerTeam(1, 1, 0);
    sb.startGame(0);
    sb.setSimulationSpeed(30);
    await runUntil(sb, (frame) => frame >= 20);
    sb.startRecording();
    const startedAt = sb.currentFrameNo;
    await runUntil(sb, (frame) => frame >= 150);

    const clips = new Clips(API);
    Object.defineProperty(clips, 'room', { value: sb });
    clips.active = true;
    clips.initialize();
    assert.equal(sb.isRecording(), true);
    await runUntil(sb, (frame) => frame >= 300);
    sb.setSimulationSpeed(0);
    const live = discs(sb.state);
    const result = playReplay(sb.stopRecording());
    assert.ok(Math.abs(result.frames - (sb.currentFrameNo - startedAt)) <= 1, `${result.frames} frames`);
    assert.equal(maxError(result.discs, live), 0);
    clips.finalize();
  } finally {
    sb.destroy();
  }
});

test('saveClip writes a readable .hbr2 file into the configured folder', async () => {
  const { mkdtempSync, readdirSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'clips-'));
  const sb = Room.sandbox({}, {});
  try {
    sb.playerJoin(1, 'a', 'tr', '', 'c1', 'x');
    sb.setPlayerTeam(1, 1, 0);
    sb.startGame(0);
    const clips = new Clips(API);
    Object.defineProperty(clips, 'room', { value: sb });
    clips.active = true;
    clips.folder = dir;
    clips.initialize();
    sb.setSimulationSpeed(30);
    await runUntil(sb, (frame) => frame >= 120);
    sb.setSimulationSpeed(0);
    clips.saveClip();
    const files = readdirSync(dir);
    assert.equal(files.length, 1);
    assert.match(files[0], /^Clip-\d{4}-\d{2}-\d{2}-\d{2}h\d{2}m\d{2}s\.hbr2$/);
    assert.ok(Replay.readAll(new Uint8Array(readFileSync(join(dir, files[0])))).totalFrames > 0);
    clips.finalize();
  } finally {
    sb.destroy();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('clips taken during a Rec recording do not damage the recording', async () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sb = Room.sandbox({}, {});
  try {
    sb.playerJoin(1, 'a', 'tr', '', 'c1', 'x');
    sb.playerJoin(2, 'b', 'tr', '', 'c2', 'y');
    sb.setPlayerTeam(1, 1, 0);
    sb.setPlayerTeam(2, 2, 0);
    sb.startGame(0);
    const clips = new Clips(API);
    Object.defineProperty(clips, 'room', { value: sb });
    clips.clipSeconds = 5; // 300 frames, so the buffer rotates many times during the recording
    clips.active = true;
    clips.initialize();

    sb.setSimulationSpeed(30);
    let recStart = null;
    const clipFrames = [];
    await runUntil(sb, (frame) => {
      if (rnd() < 0.5) sb.playerInput((rnd() * 32) | 0, 1 + ((rnd() * 2) | 0));
      clips.onGameTick();
      if (recStart == null && frame >= 100) {
        sb.startRecording();
        recStart = sb.currentFrameNo;
      }
      // F8 several times while recording, including twice in a row and right after starting
      if (recStart != null && [recStart + 1, 400, 401, 900, 1500].some((f) => frame >= f && !clipFrames.includes(f))) {
        const f = [recStart + 1, 400, 401, 900, 1500].find((x) => frame >= x && !clipFrames.includes(x));
        clipFrames.push(f);
        const clip = Replay.readAll(clips.buildClip());
        assert.ok(clip.totalFrames > 0 && clip.totalFrames <= 300, `clip at ${frame}: ${clip.totalFrames} frames`);
        assert.equal(sb.isRecording(), true, 'Rec is still on after a clip');
      }
      return frame >= 1800;
    });
    sb.setSimulationSpeed(0);
    const live = discs(sb.state);
    assert.equal(clipFrames.length, 5);

    const lastClip = playReplay(clips.buildClip());
    assert.equal(maxError(lastClip.discs, live), 0);

    const recording = playReplay(sb.stopRecording());
    assert.equal(recording.frames, sb.currentFrameNo - recStart, 'the whole recording is there');
    assert.equal(maxError(recording.discs, live), 0, 'and it replays exactly');
    clips.finalize();
  } finally {
    sb.destroy();
  }
});
