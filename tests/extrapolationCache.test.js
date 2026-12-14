import test from 'node:test';
import assert from 'node:assert/strict';
import { EXPECTED_F4_SOURCE, createCachedF4, installExtrapolationCache } from '../src/features/game/extrapolationCache.js';

// The library's own F4, compiled from the exact source the cache is pinned to.
const originalF4 = new Function(`return ${EXPECTED_F4_SOURCE}`)();

// Minimal stand-in for node-haxball's state: V_(id) copies into one reusable shadow object (like the
// library), j$(dt) is a deterministic physics step that depends on the current state.
class FakeState {
  constructor(n = 3) {
    this.gameState = { physicsState: { discs: Array.from({ length: n }, (_, i) => ({ pos: { x: i, y: -i }, v: { x: 1 + i, y: 0.5 } })) } };
    this.U_ = -1;
    this.D$ = null;
  }
  V_(id) {
    if (id !== this.U_) {
      if (!this.D$) this.D$ = new FakeState(this.gameState.physicsState.discs.length);
      this.U_ = id;
      this.D$.gameState.physicsState.discs.forEach((d, i) => {
        const s = this.gameState.physicsState.discs[i];
        d.pos.x = s.pos.x; d.pos.y = s.pos.y; d.v.x = s.v.x; d.v.y = s.v.y;
      });
    }
    return this.D$;
  }
  j$(dt) {
    for (const d of this.gameState.physicsState.discs) {
      d.pos.x += d.v.x * dt; d.pos.y += d.v.y * dt;
      d.v.x *= 0.96 ** dt; d.v.y = d.v.y * 0.96 + 0.01 * d.pos.x * dt; // non-linear: order matters
    }
  }
}

const event = (N$, disc, dvx, J$ = true) => ({ N$, fD: { J$ }, e: (s) => { s.gameState.physicsState.discs[disc].v.x += dvx; } });

function makeInternal() {
  return {
    c: new FakeState(), N: 100, J_: 0, fr: 120, by: 0, Qy: null,
    OD: { $_: [] },
    oy: { $_: [], fd(od, local) { this.$_ = [...od.$_, ...local.$_].sort((p, q) => p.N$ - q.N$); } },
  };
}

// Advances the confirmed state by one frame, like the library's R4 (applies due events, steps, N++).
function confirmFrame(internal) {
  internal.Qy = null;
  const list = internal.OD.$_;
  while (list.length && list[0].N$ <= internal.N) {
    const U = list.shift();
    if (U.fD.J$) U.e(internal.c);
  }
  internal.c.j$(1);
  internal.N++;
}

const positions = (s) => s.gameState.physicsState.discs.flatMap((d) => [d.pos.x, d.pos.y]);

function runScenario(useCache) {
  const internal = makeInternal();
  if (useCache) internal.F4 = createCachedF4(originalF4, { selfCheckInterval: 0 });
  else internal.F4 = originalF4;
  const local = { $_: [] };
  const results = [];
  // 60 render calls across several game frames, with fractional dt, events and local inputs arriving.
  for (let call = 0; call < 60; call++) {
    if (call % 7 === 6) confirmFrame(internal);
    if (call === 10) internal.OD.$_.push(event(102, 0, 0.5));
    if (call === 20) internal.OD.$_.push(event(internal.N + 1, 1, -0.3), event(internal.N + 3, 2, 0.2, false));
    if (call === 30) local.$_ = [event(internal.N + 2, 2, 1)];
    if (call === 40) internal.J_++; // an event applied directly at the current frame
    if (call === 40) internal.c.gameState.physicsState.discs[0].v.x += 2;
    const dt = 2 + (call % 5) * 0.37 + (call > 45 ? 3 : 0);
    const state = internal.F4(dt, call % 3 === 0 ? local : null);
    results.push(positions(state));
  }
  return results;
}

test('cached F4 produces exactly the same states as the original', () => {
  const expected = runScenario(false);
  const actual = runScenario(true);
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i++) {
    expected[i].forEach((v, j) => assert.ok(Math.abs(v - actual[i][j]) < 1e-9, `call ${i}, value ${j}: ${actual[i][j]} vs ${v}`));
  }
});

test('cached F4 reuses the full steps between game frames', () => {
  const internal = makeInternal();
  let steps = 0;
  const j$ = FakeState.prototype.j$;
  FakeState.prototype.j$ = function (dt) { steps++; return j$.call(this, dt); };
  try {
    internal.F4 = createCachedF4(originalF4, { selfCheckInterval: 0 });
    internal.F4(5.5, null); // 5 full steps + 1 fractional
    const afterFirst = steps;
    internal.F4(5.7, null); // same frame: only the fractional step
    internal.F4(5.9, null);
    assert.equal(afterFirst, 6);
    assert.equal(steps - afterFirst, 2);
  } finally {
    FakeState.prototype.j$ = j$;
  }
});

test('self-check detects a stale cache and reports it', () => {
  const internal = makeInternal();
  let mismatches = 0;
  internal.F4 = createCachedF4(originalF4, { selfCheckInterval: 2, onMismatch: () => mismatches++ });
  internal.F4(4.5, null);
  // Mutate the confirmed state behind the cache's back (no key changes).
  internal.c.gameState.physicsState.discs[0].v.x += 5;
  const state = internal.F4(4.5, null);
  assert.equal(mismatches, 1);
  // The returned state is the correct (original) one.
  const reference = makeInternal();
  reference.c.gameState.physicsState.discs[0].v.x += 5;
  assert.deepEqual(positions(state), positions(originalF4.call(reference, 4.5, null)));
});

test('install only patches the exact expected library version', () => {
  const silent = { info() {}, warn() {} };
  assert.equal(installExtrapolationCache({ r: { F4: function () {} } }, { log: silent }), null);
  assert.equal(installExtrapolationCache({}, { log: silent }), null);
  const internal = Object.create({ F4: originalF4 });
  const uninstall = installExtrapolationCache({ r: internal }, { log: silent });
  assert.equal(typeof uninstall, 'function');
  assert.notEqual(internal.F4, originalF4);
  uninstall();
  assert.equal(internal.F4, originalF4);
});
