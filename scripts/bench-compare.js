#!/usr/bin/env node
// Compares benchmark reports written by the in-game `/bench` command.
//
//   npm run bench:compare -- <baseline> <candidate>
//
// Each side can be a single .json report or a folder of them (repeated runs of the same build).
// With several runs per side, each metric uses the median run, and a change only counts as
// better/worse when the two sides' run ranges don't overlap.
//
//   --noise <percent>   changes smaller than this are shown as "same" (default 3)
//   --json              print the comparison as JSON instead of a table

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { compareGroups, REPORT_VERSION } from "../src/features/game/benchmarkStats.js";

function usage(message) {
  if (message) console.error(`Error: ${message}\n`);
  console.error("Usage: node scripts/bench-compare.js <baseline.json|dir> <candidate.json|dir> [--noise 3] [--json]");
  process.exit(1);
}

function loadGroup(target) {
  if (!fs.existsSync(target)) usage(`${target} does not exist`);
  const files = fs.statSync(target).isDirectory()
    ? fs.readdirSync(target).filter((f) => f.endsWith(".json")).sort().map((f) => path.join(target, f))
    : [target];
  if (files.length === 0) usage(`no .json reports in ${target}`);
  return files.map((file) => {
    const report = JSON.parse(fs.readFileSync(file, "utf8"));
    if (report.version !== REPORT_VERSION || !report.summary) usage(`${file} is not a benchmark report (v${REPORT_VERSION})`);
    return { ...report, file };
  });
}

const args = process.argv.slice(2);
const positional = [];
let noisePercent = 3, asJson = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--noise") noisePercent = Number(args[++i]);
  else if (args[i] === "--json") asJson = true;
  else positional.push(args[i]);
}
if (positional.length !== 2 || !(noisePercent >= 0)) usage();

const base = loadGroup(positional[0]);
const candidate = loadGroup(positional[1]);
const { rows, mismatches } = compareGroups(base, candidate, { noisePercent });

if (asJson) {
  console.log(JSON.stringify({ base: base.map((r) => r.file), candidate: candidate.map((r) => r.file), rows, mismatches }, null, 2));
  process.exit(0);
}

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, text) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
const describe = (group) => {
  const meta = group[0].meta;
  const git = meta.git?.commit ? `${meta.git.commit}${meta.git.dirty ? "+dirty" : ""}` : "unknown commit";
  return `${meta.label || "(no label)"} @ ${git} — ${group.length} run${group.length > 1 ? "s" : ""}`;
};
const fmt = (stat) => {
  if (!stat) return "n/a";
  const allIntegers = [stat.value, stat.min, stat.max].every(Number.isInteger);
  const digits = allIntegers || Math.abs(stat.value) >= 100 ? 0 : Math.abs(stat.value) >= 10 ? 1 : 2;
  const value = stat.value.toFixed(digits);
  return stat.runs > 1 && stat.max !== stat.min ? `${value} (${stat.min.toFixed(digits)}–${stat.max.toFixed(digits)})` : value;
};

console.log(`Baseline:  ${describe(base)}`);
console.log(`Candidate: ${describe(candidate)}`);
const s = base[0].meta.settings || {};
console.log(`Settings:  ${s.backend ?? "?"}, targetFPS ${s.targetFPS ?? "?"}, ${s.canvasWidth}x${s.canvasHeight} @${s.devicePixelRatio}x, ` +
  `extrapolation ${s.extrapolation ?? "?"}ms, immediateRender ${s.immediateRender ? "on" : "off"}, stadium "${s.stadium ?? "?"}"`);

if (mismatches.length) {
  console.log(paint("33", "\n⚠ Runs were made with different settings, so the comparison is not apples to apples:"));
  for (const m of mismatches) console.log(paint("33", `   ${m.key}: ${m.values.map((v) => JSON.stringify(v)).join(" vs ")}`));
}

const table = rows.map((row) => {
  const change = row.changePercent == null ? "" : `${row.changePercent > 0 ? "+" : ""}${row.changePercent.toFixed(1)}%`;
  const mark = { better: paint("32", "better"), worse: paint("31", "worse"), same: paint("90", "same"), "n/a": paint("90", "n/a") }[row.verdict];
  return {
    group: row.group,
    cells: [`${row.label}${row.unit ? ` (${row.unit})` : ""}`, fmt(row.base), fmt(row.candidate), change, mark],
  };
});
const headers = ["Metric", "Baseline", "Candidate", "Change", ""];
// eslint-disable-next-line no-control-regex -- strips the ANSI color codes added above
const strip = (text) => text.replace(/\x1b\[\d+m/g, "");
const widths = headers.map((h, i) => Math.max(strip(h).length, ...table.map((r) => strip(r.cells[i]).length)));
const line = (cells) => cells.map((c, i) => (i === 0 ? c.padEnd(widths[i] + c.length - strip(c).length) : c.padStart(widths[i] + c.length - strip(c).length))).join("  ");

let lastGroup = null;
console.log("\n" + line(headers));
for (const row of table) {
  if (row.group !== lastGroup) {
    console.log(paint("1", `\n${row.group}`));
    lastGroup = row.group;
  }
  console.log(line(row.cells));
}

const better = rows.filter((r) => r.verdict === "better").length;
const worse = rows.filter((r) => r.verdict === "worse").length;
console.log(`\n${paint("32", `${better} better`)}, ${paint("31", `${worse} worse`)}, ${rows.length - better - worse} same/n.a.` +
  (base.length < 3 || candidate.length < 3 ? paint("90", "  (tip: 3+ runs per side make the verdicts much more reliable)") : ""));
