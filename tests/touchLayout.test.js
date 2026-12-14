import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultLayout, resolveLayout, moveSide, MAX_SIZE, MIN_SIZE } from '../src/features/game/components/touchLayout.js';

test('the default layout keeps the classic corners on any screen', () => {
  const layout = defaultLayout(1000, 500);
  assert.deepEqual(layout.move, { x: 0.1, y: 0.8, size: 1 });
  assert.deepEqual(layout.kick, { x: 0.912, y: 0.824, size: 1 });
  assert.equal(moveSide(layout), 'left');
});

test('resolveLayout keeps valid saved spots, clamps them and falls back per control', () => {
  const layout = resolveLayout({ move: { x: 0.8, y: 1.4, size: 9 }, kick: { x: 'a', y: 0.5 } }, 1000, 500);
  assert.deepEqual(layout.move, { x: 0.8, y: 1, size: MAX_SIZE });
  assert.deepEqual(layout.kick, defaultLayout(1000, 500).kick);
  assert.equal(resolveLayout({ view: { x: 0.5, y: 0.5, size: 0.1 } }, 1000, 500).view.size, MIN_SIZE);
  assert.equal(moveSide(layout), 'right');
  assert.deepEqual(resolveLayout(undefined, 1000, 500), defaultLayout(1000, 500));
});
