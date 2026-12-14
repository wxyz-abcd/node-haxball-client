// Pure statistics helpers shared by the in-game benchmark (benchmark.js) and the
// comparison script (scripts/bench-compare.js). No DOM access here so it can be unit-tested.

export const REPORT_VERSION = 1;

// `better` tells the comparison which direction is an improvement.
export const METRICS = [
  { key: "fps", label: "Average FPS", unit: "fps", better: "higher", group: "Frames" },
  { key: "frameInterval.p50", label: "Frame time p50", unit: "ms", better: "lower", group: "Frames" },
  { key: "frameInterval.p95", label: "Frame time p95", unit: "ms", better: "lower", group: "Frames" },
  { key: "frameInterval.p99", label: "Frame time p99", unit: "ms", better: "lower", group: "Frames" },
  { key: "frameInterval.max", label: "Worst frame", unit: "ms", better: "lower", group: "Frames" },
  { key: "stuttersPerMin", label: "Stutters / min (>2.5x median)", unit: "", better: "lower", group: "Frames" },
  { key: "hitches", label: "Hitches (>50ms frames)", unit: "", better: "lower", group: "Frames" },
  { key: "renderCpu.p50", label: "Render CPU p50", unit: "ms", better: "lower", group: "Render cost" },
  { key: "renderCpu.p95", label: "Render CPU p95", unit: "ms", better: "lower", group: "Render cost" },
  { key: "renderCpu.p99", label: "Render CPU p99", unit: "ms", better: "lower", group: "Render cost" },
  { key: "inputSendDelay.p50", label: "Key -> sent p50", unit: "ms", better: "lower", group: "Input" },
  { key: "inputSendDelay.p95", label: "Key -> sent p95", unit: "ms", better: "lower", group: "Input" },
  { key: "inputSendDelay.max", label: "Key -> sent max", unit: "ms", better: "lower", group: "Input" },
  { key: "inputToFrame.p50", label: "Key -> on screen p50", unit: "ms", better: "lower", group: "Input" },
  { key: "inputToFrame.p95", label: "Key -> on screen p95", unit: "ms", better: "lower", group: "Input" },
  { key: "inputToFrame.max", label: "Key -> on screen max", unit: "ms", better: "lower", group: "Input" },
  { key: "inputToReaction.p50", label: "Key -> player reacts p50", unit: "ms", better: "lower", group: "Input" },
  { key: "inputToReaction.p95", label: "Key -> player reacts p95", unit: "ms", better: "lower", group: "Input" },
  { key: "inputToReaction.max", label: "Key -> player reacts max", unit: "ms", better: "lower", group: "Input" },
  { key: "longTasks.count", label: "Long tasks (>50ms)", unit: "", better: "lower", group: "Main thread" },
  { key: "longTasks.totalMs", label: "Long tasks total", unit: "ms", better: "lower", group: "Main thread" },
  { key: "cpuPercent", label: "Process CPU (1 core = 100)", unit: "%", better: "lower", group: "Main thread" },
  { key: "heap.allocMBps", label: "JS heap growth", unit: "MB/s", better: "lower", group: "Memory" },
  { key: "heap.gcPerMin", label: "GC drops / min", unit: "", better: "lower", group: "Memory" },
];

export function getMetric(summary, key) {
  let value = summary;
  for (const part of key.split(".")) {
    if (value == null) return null;
    value = value[part];
  }
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

// Linear interpolation between closest ranks; `sorted` must be ascending.
export function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank), hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

export function median(values) {
  return percentile([...values].sort((a, b) => a - b), 50);
}

export function distribution(values) {
  if (values.length === 0) return null;
  const sorted = Float64Array.from(values).sort();
  let sum = 0;
  for (const v of sorted) sum += v;
  return {
    count: sorted.length,
    mean: sum / sorted.length,
    min: sorted[0],
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: sorted[sorted.length - 1],
  };
}

/**
 * Turns the raw samples recorded during a run into the summary stored in the report.
 * raw = {
 *   durationMs,
 *   frames: [{ start, end }],              // start = room.extrapolate() call, end = frame submitted
 *   inputs: [{ t, sent, frame }],          // synthetic key event, setKeyState() call, first frame after it
 *   reactions: [{ t, reacted }],           // key press, first frame where the player's disc reacted (null = never)
 *   longTasks: [{ start, duration }],
 *   heapSamples: [bytes],                  // usedJSHeapSize sampled once per frame (may be empty)
 *   cpu: { userMs, systemMs } | null,      // process CPU time used during the run
 * }
 */
export function summarizeRun(raw) {
  const minutes = raw.durationMs / 60000;
  const frameEnds = raw.frames.map((f) => f.end);
  const intervals = [];
  for (let i = 1; i < frameEnds.length; i++) intervals.push(frameEnds[i] - frameEnds[i - 1]);
  const frameInterval = distribution(intervals);
  const stutterLimit = frameInterval ? Math.max(2.5 * frameInterval.p50, 4) : Infinity;

  const renderCpu = distribution(raw.frames.filter((f) => f.start != null).map((f) => f.end - f.start).filter((d) => d >= 0));

  const sentInputs = raw.inputs.filter((i) => i.sent != null);
  const shownInputs = raw.inputs.filter((i) => i.frame != null);

  let heap = null;
  const heapSamples = raw.heapSamples || [];
  if (heapSamples.length > 1 && heapSamples.some((v) => v !== heapSamples[0])) {
    let grown = 0, drops = 0;
    for (let i = 1; i < heapSamples.length; i++) {
      const delta = heapSamples[i] - heapSamples[i - 1];
      if (delta > 0) grown += delta;
      else if (delta < -256 * 1024) drops++; // a big drop means a garbage collection ran
    }
    heap = {
      allocMBps: grown / (1024 * 1024) / (raw.durationMs / 1000),
      gcPerMin: drops / minutes,
      startMB: heapSamples[0] / (1024 * 1024),
      endMB: heapSamples[heapSamples.length - 1] / (1024 * 1024),
    };
  }

  return {
    durationMs: raw.durationMs,
    frames: raw.frames.length,
    fps: raw.frames.length / (raw.durationMs / 1000),
    frameInterval,
    stuttersPerMin: intervals.filter((v) => v > stutterLimit).length / minutes,
    hitches: intervals.filter((v) => v > 50).length,
    renderCpu,
    inputs: raw.inputs.length,
    inputsLost: raw.inputs.length - shownInputs.length,
    inputSendDelay: distribution(sentInputs.map((i) => i.sent - i.t)),
    inputToFrame: distribution(shownInputs.map((i) => i.frame - i.t)),
    inputToReaction: distribution((raw.reactions || []).filter((r) => r.reacted != null).map((r) => r.reacted - r.t)),
    reactionsMissed: (raw.reactions || []).filter((r) => r.reacted == null).length,
    longTasks: {
      count: raw.longTasks.length,
      totalMs: raw.longTasks.reduce((sum, task) => sum + task.duration, 0),
    },
    cpuPercent: raw.cpu ? (100 * (raw.cpu.userMs + raw.cpu.systemMs)) / raw.durationMs : null,
    heap,
  };
}

// Settings that must match for two runs to be comparable.
export const COMPARABLE_SETTINGS = [
  "backend", "targetFPS", "immediateRender", "extrapolation", "resolutionScale",
  "canvasWidth", "canvasHeight", "devicePixelRatio", "stadium", "players", "roomType", "inputSource", "bots", "extrapolationCache",
];

/**
 * Compares two groups of reports (each group = repeated runs of one build).
 * Each metric uses the median across the group's runs, and the min-max of the runs as its spread.
 */
export function compareGroups(baseReports, candidateReports, { noisePercent = 3 } = {}) {
  const groupStat = (reports, key) => {
    const values = reports.map((r) => getMetric(r.summary, key)).filter((v) => v != null);
    if (values.length === 0) return null;
    return { value: median(values), min: Math.min(...values), max: Math.max(...values), runs: values.length };
  };

  const rows = METRICS.map((metric) => {
    const base = groupStat(baseReports, metric.key);
    const candidate = groupStat(candidateReports, metric.key);
    let changePercent = null, verdict = "n/a";
    if (base && candidate) {
      const diff = candidate.value - base.value;
      changePercent = base.value === 0 ? (diff === 0 ? 0 : Infinity * Math.sign(diff)) : (100 * diff) / Math.abs(base.value);
      // Overlapping run ranges, or a tiny change, are treated as noise.
      const overlap = base.runs > 1 && candidate.runs > 1 && candidate.min <= base.max && base.min <= candidate.max;
      const tiny = Math.abs(diff) < 0.05 || Math.abs(changePercent) < noisePercent;
      if (diff === 0 || tiny || overlap) verdict = "same";
      else verdict = (diff < 0) === (metric.better === "lower") ? "better" : "worse";
    }
    return { ...metric, base, candidate, changePercent, verdict };
  });

  const mismatches = [];
  const settingsOf = (reports) => reports.map((r) => r.meta?.settings || {});
  const allSettings = [...settingsOf(baseReports), ...settingsOf(candidateReports)];
  for (const key of COMPARABLE_SETTINGS) {
    const values = new Set(allSettings.map((s) => JSON.stringify(s[key] ?? null)));
    if (values.size > 1) mismatches.push({ key, values: [...values].map((v) => JSON.parse(v)) });
  }

  return { rows, mismatches };
}
