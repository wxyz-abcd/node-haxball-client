// In-game performance benchmark. Started from chat with `/bench [seconds] [label]`.
//
// It plays a fixed, repeating key pattern (so every run does the same work) and records:
//   - frame pacing:     time between submitted frames
//   - render CPU cost:  time from room.extrapolate() (start of a frame) to the frame being submitted
//   - input latency:    synthetic key event -> room.setKeyState() -> first frame drawn after it
//                       -> first frame where the player visibly reacts (velocity / kick changes)
//   - long tasks, process CPU usage and JS heap growth / GC
//
// It hooks the room from the outside (wrapping extrapolate / setKeyState and listening to the
// renderer's onRequestAnimationFrame), so it works on old and new versions of renderer.js and
// gameInput.js. That is what lets you compare a change against the code before it.
//
// Input latency is measured for every game key event that arrives during the run, using the
// event's own timestamp. By default the benchmark presses keys itself; those in-page synthetic
// events tend to fire in step with the render loop's timers, which hides frame-phase delays.
// For accurate input numbers use `/bench <s> <label> external` and send real key events from
// outside (a person, or Chrome DevTools Protocol Input.dispatchKeyEvent).
//
// The time the GPU and compositor need to put a frame on screen is not measured. Treat
// "on screen" as "frame submitted".

import { REPORT_VERSION, summarizeRun } from "./benchmarkStats.js";
import { downloadFile } from "../../utils/downloadFile.js";

const WARMUP_MS = 3000;
const BOT_ID_BASE = 1000;
const BOT_INPUT_INTERVAL_MS = 150;
const DEFAULT_DURATION_S = 30;

// One 2-second cycle of key presses, repeated for the whole run: [offset ms, "down"|"up", action].
// It moves the player in a square and kicks, so the camera, discs and text all update.
const INPUT_CYCLE_MS = 2000;
const INPUT_CYCLE = [
  [0, "down", "right"], [300, "up", "right"],
  [400, "down", "down"], [700, "up", "down"],
  [800, "down", "left"], [1100, "up", "left"],
  [1200, "down", "up"], [1500, "up", "up"],
  [1600, "down", "kick"], [1700, "up", "kick"],
  [1750, "down", "right"], [1800, "down", "down"], [1900, "up", "right"], [1950, "up", "down"],
];

const DIRECTIONS = { right: { x: 1, y: 0 }, left: { x: -1, y: 0 }, up: { x: 0, y: -1 }, down: { x: 0, y: 1 } };
const REACTION_TIMEOUT_MS = 500;
// A direction press only gets a reaction sample if the player is not already moving that way;
// otherwise "speed increased along the key's direction" is too subtle to detect reliably.
const MAX_SPEED_ALONG_DIR = 0.3;
const REACTION_THRESHOLD = 0.01;

function nodeRequire(name) {
  try { return window.require?.(name) ?? null; } catch { return null; }
}

function gitInfo() {
  const childProcess = nodeRequire("child_process");
  if (!childProcess) return { commit: null, dirty: null };
  const run = (cmd) => childProcess.execSync(cmd, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000 }).trim();
  try {
    return { commit: run("git rev-parse --short HEAD"), dirty: run("git status --porcelain").length > 0 };
  } catch {
    return { commit: null, dirty: null };
  }
}

function saveReport(report) {
  const name = `${report.meta.startedAt.replace(/[:.]/g, "-")}_${report.meta.label || report.meta.git.commit || "run"}.json`
    .replace(/[^\w.-]+/g, "_");
  const json = JSON.stringify(report, null, 2);
  const fs = nodeRequire("fs"), path = nodeRequire("path");
  if (fs && path && window.process?.cwd) {
    try {
      const dir = path.join(window.process.cwd(), "benchmarks");
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, name);
      fs.writeFileSync(file, json);
      return file;
    } catch (err) {
      console.warn("benchmark: could not write report, downloading instead", err);
    }
  }
  downloadFile(name, "application/json", json);
  return `${name} (downloaded)`;
}

/**
 * @param {object} opts
 * @param {object} opts.room           node-haxball room
 * @param {HTMLCanvasElement} opts.canvas
 * @param {() => object} opts.getKeys  player key bindings ({ up: ["KeyW", ...], ... })
 * @param {(field: string) => any} opts.getPlayerField
 * @param {(msg: string) => void} opts.notice
 */
export function createBenchmark({ room, canvas, getKeys, getPlayerField, notice }) {
  let run = null;

  function readPlayer(state) {
    const player = state?.getPlayer?.(room.currentPlayerId);
    const speed = player?.disc?.speed;
    return {
      speed: speed && Number.isFinite(speed.x) ? { x: speed.x, y: speed.y } : null,
      kicking: !!player?.isKicking,
    };
  }

  function checkReactions(now, player) {
    const pending = run.awaitingReaction;
    for (let i = pending.length - 1; i >= 0; i--) {
      const reaction = pending[i];
      let reacted = false;
      if (reaction.kick) reacted = player.kicking;
      else if (player.speed) {
        const dv = (player.speed.x - reaction.v0.x) * reaction.dir.x + (player.speed.y - reaction.v0.y) * reaction.dir.y;
        reacted = dv > REACTION_THRESHOLD;
      }
      if (reacted) reaction.reacted = now;
      if (reacted || now - reaction.t > REACTION_TIMEOUT_MS) pending.splice(i, 1);
    }
  }

  // state = extrapolated room state the frame was drawn from (renderer's onRequestAnimationFrame arg).
  function onFrame(state) {
    if (!run) return;
    const now = performance.now();
    const start = run.frameStart;
    run.frameStart = null;
    const player = readPlayer(state);
    run.lastPlayer = player;
    if (now < run.recordFrom) return;
    checkReactions(now, player);
    // start is null if extrapolate could not be hooked; the frame still counts for pacing.
    run.frames.push({ start, end: now });
    // A frame is drawn synchronously (extrapolate -> submit), so any input sent before this
    // callback was sent before the frame started, and is part of it.
    for (const input of run.awaitingFrame) input.frame = now;
    run.awaitingFrame.length = 0;
    if (run.heapSupported) run.heapSamples.push(performance.memory.usedJSHeapSize);
  }

  function hook(name, wrapper) {
    const hadOwn = Object.prototype.hasOwnProperty.call(room, name);
    const original = room[name];
    room[name] = wrapper(original);
    run.restore.push(() => {
      if (hadOwn) room[name] = original;
      else delete room[name];
    });
  }

  function keyCodeFor(action) {
    return getKeys()?.[action]?.[0] ?? null;
  }

  function dispatchKey(type, action) {
    const code = keyCodeFor(action);
    if (!code) return;
    if (type === "down") run.held.add(code);
    else run.held.delete(code);
    window.dispatchEvent(new KeyboardEvent(type === "down" ? "keydown" : "keyup", { code, key: code, bubbles: true }));
  }

  function actionForCode(code) {
    const keys = getKeys() || {};
    for (const action of Object.keys(keys)) {
      if (keys[action]?.includes(code)) return action;
    }
    return null;
  }

  // Capture listener on window: runs before the game's own key handlers, for synthetic and real events.
  function onKeyEvent(e) {
    if (!run || e.repeat) return;
    const action = actionForCode(e.code);
    if (!action) return;
    const t = e.timeStamp || performance.now(); // when the browser created the event
    if (t < run.recordFrom) return;
    const input = { t, sent: null, frame: null };
    run.inputs.push(input);
    run.awaitingSend.push(input);
    if (e.type === "keydown") queueReaction(t, action);
  }

  function queueReaction(t, action) {
    const last = run.lastPlayer;
    if (!last) return;
    if (action === "kick") {
      if (last.kicking) return;
      const reaction = { t, kick: true, reacted: null };
      run.reactions.push(reaction);
      run.awaitingReaction.push(reaction);
      return;
    }
    const dir = DIRECTIONS[action];
    if (!dir || !last.speed) return;
    if (last.speed.x * dir.x + last.speed.y * dir.y > MAX_SPEED_ALONG_DIR) return;
    const reaction = { t, dir, v0: last.speed, reacted: null };
    run.reactions.push(reaction);
    run.awaitingReaction.push(reaction);
  }

  function scheduleInputs() {
    let cycleStart = run.startedAt, index = 0;
    const step = () => {
      if (!run) return;
      const [offset, type, action] = INPUT_CYCLE[index];
      const due = cycleStart + offset;
      const now = performance.now();
      if (now < due) {
        run.inputTimer = setTimeout(step, due - now);
        return;
      }
      if (document.activeElement !== canvas) canvas.focus(); // keys are ignored while chat is focused
      dispatchKey(type, action);
      index++;
      if (index === INPUT_CYCLE.length) {
        index = 0;
        cycleStart += INPUT_CYCLE_MS;
      }
      run.inputTimer = setTimeout(step, 0);
    };
    step();
  }

  function settingsSnapshot() {
    const renderer = room.renderer || {};
    const playerRenderer = getPlayerField?.("renderer") || {};
    return {
      backend: renderer.getBackendName?.() ?? (renderer.webGPU ? "webgpu-requested" : "webgl"),
      targetFPS: renderer.targetFPS ?? null,
      immediateRender: !!playerRenderer.immediateRender,
      extrapolation: renderer.extrapolation ?? null,
      resolutionScale: renderer.resolutionScale ?? null,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      devicePixelRatio: window.devicePixelRatio,
      stadium: room.stadium?.name ?? null,
      players: room.players?.length ?? null,
      isHost: !!room.isHost,
      // true when extrapolationCache.js replaced the library's F4 on this room.
      extrapolationCache: !!room.r && Object.prototype.hasOwnProperty.call(room.r, "F4") &&
        room.r.F4 !== Object.getPrototypeOf(room.r)?.F4,
      // Which screen the room came from: #/CreateRoom (hosted, networked), #/JoinRoom/... or #/CreateSandbox.
      roomType: (window.location.hash.match(/^#\/(\w+)/) || [])[1] ?? null,
    };
  }

  // A default stadium name ("Huge") or a path to an .hbs file.
  function loadStadium(stadium) {
    const utils = window.API?.Utils;
    if (/\.hbs$/i.test(stadium)) {
      const fs = nodeRequire("fs");
      try {
        const text = fs.readFileSync(stadium, "utf8");
        return utils.parseStadium(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text); // strip BOM
      } catch (err) {
        notice(`Benchmark: could not load stadium file "${stadium}": ${err.message}`);
        return null;
      }
    }
    const all = utils?.getDefaultStadiums?.() || [];
    const found = all.find((s) => s.name.toLowerCase() === stadium.toLowerCase());
    if (!found) notice(`Benchmark: unknown stadium "${stadium}". Options: ${all.map((s) => s.name).join(", ")}, or a path to an .hbs file`);
    return found || null;
  }

  // Host-only load scenario: switch stadium and fill the teams with bots (fake players), so a
  // crowded room (e.g. 15v15 on a big map) can be reproduced locally instead of in a live room.
  function setupScenario({ bots = 0, stadium = null }) {
    if (!room.isHost) {
      notice("Benchmark: bots/stadium options need you to be the room host.");
      return false;
    }
    if (room.gameState) room.stopGame();
    if (stadium) {
      const found = loadStadium(stadium);
      if (!found) return false;
      room.setCurrentStadium(found);
    }
    room.setPlayerTeam(room.currentPlayerId, 1);
    if (bots > 0) {
      // Striped, angled team colors and some long names, like most crowded public rooms use.
      room.setTeamColors(1, 60, 0xffffff, 0xe56e56, 0x7a1f1f, 0xe56e56);
      room.setTeamColors(2, 0, 0xffffff, 0x5689e5, 0x0f2a5e, 0x5689e5);
    }
    for (let i = 0; i < bots; i++) {
      const id = BOT_ID_BASE + i;
      const name = i % 3 === 0 ? `bot ${i + 1} with a long nickname` : `bot ${i + 1}`;
      if (!room.getPlayer(id)) room.fakePlayerJoin(id, name, "ar", String((i % 99) + 1), "bench", "bench");
      // Me + odd bots on Red, even bots on Blue: 29 bots gives 15v15.
      room.setPlayerTeam(id, i % 2 === 0 ? 2 : 1);
    }
    room.startGame();
    return true;
  }

  // Bots press random keys (seeded, so every run gets the same sequence) to keep discs moving and colliding.
  function driveBots(bots) {
    let seed = 12345;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    run.botTimer = setInterval(() => {
      if (!run) return;
      for (let i = 0; i < bots; i++) {
        let input = 0;
        const r = random();
        if (r < 0.3) input |= 8; else if (r < 0.6) input |= 4; // right / left
        const r2 = random();
        if (r2 < 0.3) input |= 2; else if (r2 < 0.6) input |= 1; // down / up
        if (random() < 0.15) input |= 16; // kick
        room.fakeSendPlayerInput(input, BOT_ID_BASE + i);
      }
    }, BOT_INPUT_INTERVAL_MS);
  }

  function start(durationS = DEFAULT_DURATION_S, label = "", { external = false, prepared = false, bots = 0, stadium = null } = {}) {
    if (run) {
      notice("Benchmark already running. Use /bench stop to cancel it.");
      return;
    }
    if (!prepared && (bots > 0 || stadium)) {
      if (!setupScenario({ bots, stadium })) return;
      notice(`Benchmark: ${bots} bots${stadium ? ` on ${stadium}` : ""} set up, starting in 2s...`);
      setTimeout(() => start(durationS, label, { external, prepared: true, bots, stadium }), 2000);
      return;
    }
    if (!room.gameState || !room.currentPlayer?.disc) {
      // As host we can set the game up ourselves: join Red and start the match, then retry.
      if (room.isHost && !prepared) {
        if (!room.currentPlayer?.disc) room.setPlayerTeam(room.currentPlayerId, 1);
        if (!room.gameState) room.startGame();
        notice("Benchmark: moved you to Red and started the game, starting in 2s...");
        setTimeout(() => start(durationS, label, { external, prepared: true, bots, stadium }), 2000);
        return;
      }
      notice("Benchmark: start a game and join a team first.");
      return;
    }
    const durationMs = Math.max(5, durationS) * 1000;
    const now = performance.now();
    run = {
      label,
      startedAt: now,
      recordFrom: now + WARMUP_MS,
      endAt: now + WARMUP_MS + durationMs,
      durationMs,
      frames: [],
      inputs: [],
      awaitingSend: [],
      awaitingFrame: [],
      reactions: [],
      awaitingReaction: [],
      lastPlayer: null,
      longTasks: [],
      heapSamples: [],
      heapSupported: !!performance.memory,
      held: new Set(),
      restore: [],
      frameStart: null,
      cpuStart: null,
      settings: { ...settingsSnapshot(), inputSource: external ? "external" : "synthetic", bots },
      startedAtIso: new Date().toISOString(),
    };

    hook("extrapolate", (original) => function (...args) {
      if (run) run.frameStart = performance.now();
      return original.apply(this, args);
    });
    hook("setKeyState", (original) => function (...args) {
      if (run) {
        const now = performance.now();
        for (const input of run.awaitingSend) {
          input.sent = now;
          run.awaitingFrame.push(input);
        }
        run.awaitingSend.length = 0;
      }
      return original.apply(this, args);
    });

    window.addEventListener("keydown", onKeyEvent, true);
    window.addEventListener("keyup", onKeyEvent, true);
    run.restore.push(() => {
      window.removeEventListener("keydown", onKeyEvent, true);
      window.removeEventListener("keyup", onKeyEvent, true);
    });

    if (PerformanceObserver.supportedEntryTypes?.includes("longtask")) {
      const observer = new PerformanceObserver((list) => {
        if (!run) return;
        for (const entry of list.getEntries()) {
          if (entry.startTime >= run.recordFrom) run.longTasks.push({ start: entry.startTime, duration: entry.duration });
        }
      });
      observer.observe({ type: "longtask" });
      run.restore.push(() => observer.disconnect());
    }

    run.warmupTimer = setTimeout(() => {
      if (run) run.cpuStart = window.process?.cpuUsage?.() ?? null;
    }, WARMUP_MS);
    run.endTimer = setTimeout(finish, WARMUP_MS + durationMs);
    notice(`Benchmark started: ${WARMUP_MS / 1000}s warm-up + ${durationMs / 1000}s recording. ` +
      (external ? "Recording external key input." : "Don't touch the keyboard or mouse."));
    canvas.focus();
    if (!external) scheduleInputs();
    if (bots > 0) driveBots(bots);
  }

  function teardown() {
    clearTimeout(run.inputTimer);
    clearInterval(run.botTimer);
    clearTimeout(run.warmupTimer);
    clearTimeout(run.endTimer);
    for (const code of run.held) window.dispatchEvent(new KeyboardEvent("keyup", { code, key: code, bubbles: true }));
    run.restore.reverse().forEach((restore) => restore());
  }

  function finish() {
    if (!run) return;
    const current = run;
    const cpuEnd = current.cpuStart ? window.process.cpuUsage(current.cpuStart) : null;
    teardown();
    run = null;

    const summary = summarizeRun({
      durationMs: current.durationMs,
      frames: current.frames,
      inputs: current.inputs,
      // Reactions still pending when the run ended had no chance to happen: don't count them as missed.
      reactions: current.reactions.filter((r) => !current.awaitingReaction.includes(r)),
      longTasks: current.longTasks,
      heapSamples: current.heapSamples,
      cpu: cpuEnd ? { userMs: cpuEnd.user / 1000, systemMs: cpuEnd.system / 1000 } : null,
    });
    const report = {
      version: REPORT_VERSION,
      meta: {
        label: current.label,
        startedAt: current.startedAtIso,
        git: gitInfo(),
        settings: current.settings,
        userAgent: navigator.userAgent,
      },
      summary,
    };
    const file = saveReport(report);
    const fmt = (v, digits = 1) => (v == null ? "n/a" : v.toFixed(digits));
    notice(`Benchmark done: ${fmt(summary.fps, 0)} FPS, frame p99 ${fmt(summary.frameInterval?.p99)}ms, ` +
      `render CPU p95 ${fmt(summary.renderCpu?.p95, 2)}ms, key->player reacts p50 ${fmt(summary.inputToReaction?.p50)}ms.`);
    notice(`Report saved: ${file}`);
  }

  function stop() {
    if (!run) {
      notice("No benchmark is running.");
      return;
    }
    teardown();
    run = null;
    notice("Benchmark cancelled.");
  }

  return {
    start,
    stop,
    onFrame,
    isRunning: () => !!run,
    dispose: () => { if (run) { teardown(); run = null; } },
  };
}
