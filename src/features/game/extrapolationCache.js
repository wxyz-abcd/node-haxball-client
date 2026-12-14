// Speeds up room.extrapolate() by caching the expensive part between render frames.
//
// How node-haxball extrapolates (internal F4 method): every call copies the last confirmed game
// state, then runs one full physics step per 60Hz frame that has to be predicted (one per ~16ms of
// ping, plus the extrapolation setting), and finally one fractional step for smooth motion between
// frames. As a client in a crowded room (30 players, big map) those full steps took ~65% of all CPU
// time, and they are recomputed on every rendered frame even though they only change once per game
// frame or when a new event (input) arrives.
//
// This cache keeps the state after the full steps and, while nothing it depends on changes, each
// render frame only copies it and runs the fractional step. The result is the same computation:
// same starting state, same events, same deterministic physics.
//
// Safety:
//  - Installed only if the library's F4 source is exactly the one this was written against
//    (node-haxball 2.3.0). Any other version runs unpatched.
//  - Invalidated when the confirmed state, frame number, applied-event count, step count, the
//    consumed event list, or the confirmed state's copy buffer changes, or when the library resets
//    its own extrapolation cache (Qy = null).
//  - Self-check: every SELF_CHECK_INTERVAL calls it also runs the original and compares all disc
//    positions; on any mismatch it uninstalls itself and logs a warning.

export const EXPECTED_F4_SOURCE =
  "function($,_){if($<=0)return this.c;$>this.fr&&($=this.fr);var D=this.Qy=this.c.V_(++this.by),r;_!=null?(this.oy.fd(this.OD,_),r=this.oy):r=this.OD,r=r.$_;for(var c=0,f=r.length,a=$|0,L=this.N,g=L+a;L<=g;L++){for(;c<f;){var U=r[c];if(U.N$>L)break;U.fD.J$&&U.e(D),c++}D.j$(L!=g?1:$-a)}return this.oy.$_.length=0,D}";

const SELF_CHECK_INTERVAL = 200;
const SELF_CHECK_EPSILON = 1e-6;

function discPositions(state) {
  const discs = state?.gameState?.physicsState?.discs;
  if (!discs) return null;
  const out = new Array(discs.length * 2);
  for (let i = 0; i < discs.length; i++) {
    out[2 * i] = discs[i].pos.x;
    out[2 * i + 1] = discs[i].pos.y;
  }
  return out;
}

function samePositions(a, b) {
  if (!a || !b || a.length !== b.length) return a === b;
  for (let i = 0; i < a.length; i++) {
    if (!(Math.abs(a[i] - b[i]) <= SELF_CHECK_EPSILON)) return false;
  }
  return true;
}

// Builds the cached replacement for F4, bound to one internal room object.
// `original` is the library's F4; `onMismatch` is called if the self-check fails.
export function createCachedF4(original, { onMismatch, selfCheckInterval = SELF_CHECK_INTERVAL } = {}) {
  const cache = { c: null, N: -1, J: -1, a: -1, baseId: -1, consumed: [], base: null };
  let calls = 0;

  return function cachedF4(dt, local) {
    if (dt <= 0) return this.c;
    if (dt > this.fr) dt = this.fr;
    let list;
    if (local != null) {
      this.oy.fd(this.OD, local);
      list = this.oy.$_;
    } else {
      list = this.OD.$_;
    }
    const a = dt | 0, N = this.N, g = N + a;

    // Events applied during the full steps: those for frames up to g-1 (none when a = 0).
    let idx = 0;
    if (a > 0) while (idx < list.length && list[idx].N$ <= g - 1) idx++;

    let hit = cache.base !== null && this.Qy !== null && cache.c === this.c && cache.N === N &&
      cache.J === this.J_ && cache.a === a && cache.baseId === this.c.U_ && cache.consumed.length === idx;
    if (hit) {
      for (let i = 0; i < idx; i++) {
        if (cache.consumed[i] !== list[i]) { hit = false; break; }
      }
    }

    if (!hit) {
      const base = this.c.V_(++this.by);
      let k = 0;
      for (let L = N; L < g; L++) {
        while (k < list.length) {
          const U = list[k];
          if (U.N$ > L) break;
          if (U.fD.J$) U.e(base);
          k++;
        }
        base.j$(1);
      }
      cache.c = this.c; cache.N = N; cache.J = this.J_; cache.a = a; cache.baseId = this.c.U_;
      cache.consumed = list.slice(0, k);
      cache.base = base;
      idx = k;
    }

    // Per render frame: copy the cached state, apply the events of frame g, then the fractional step.
    const D = cache.base.V_(++this.by);
    for (let k = idx; k < list.length; k++) {
      const U = list[k];
      if (U.N$ > g) break;
      if (U.fD.J$) U.e(D);
    }
    D.j$(dt - a);
    this.oy.$_.length = 0;
    this.Qy = D;

    if (selfCheckInterval > 0 && ++calls % selfCheckInterval === 0) {
      const cached = discPositions(D);
      const reference = original.call(this, dt, local); // overwrites the base copy -> next call recomputes
      if (!samePositions(cached, discPositions(reference))) {
        onMismatch?.();
        return reference;
      }
      this.Qy = D;
    }
    return D;
  };
}

/**
 * Installs the cache on a node-haxball room. Returns an uninstall function, or null when the
 * room's internals don't match the expected library version (then nothing is changed).
 */
export function installExtrapolationCache(room, { log = console } = {}) {
  const internal = room?.r;
  const original = internal?.F4;
  if (typeof original !== "function" || original.toString() !== EXPECTED_F4_SOURCE) {
    log.info?.("[extrapolationCache] not installed: node-haxball internals differ from the expected version");
    return null;
  }
  const hadOwn = Object.prototype.hasOwnProperty.call(internal, "F4");
  const uninstall = () => {
    if (internal.F4 === original) return;
    if (hadOwn) internal.F4 = original;
    else delete internal.F4; // falls back to the prototype method
  };
  log.info?.("[extrapolationCache] installed");
  internal.F4 = createCachedF4(original, {
    onMismatch: () => {
      log.warn?.("[extrapolationCache] self-check mismatch, disabling the cache");
      uninstall();
    },
  });
  return uninstall;
}
