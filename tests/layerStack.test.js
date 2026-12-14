import test from 'node:test';
import assert from 'node:assert/strict';
import { createLayerStack } from '../src/components/layerStack.js';

const key = (k = 'Escape', extra = {}) => {
  const e = { key: k, repeat: false, isComposing: false, prevented: false, stopped: false, ...extra };
  e.preventDefault = () => { e.prevented = true; };
  e.stopImmediatePropagation = () => { e.stopped = true; };
  return e;
};

test('Escape closes only the layer opened last, one per press', () => {
  const stack = createLayerStack();
  const closed = [];
  const removers = {};
  const open = (name) => {
    removers[name] = stack.push(() => {
      closed.push(name);
      removers[name]();
    });
  };
  open('settings');
  open('confirm');

  assert.equal(stack.handleKeyDown(key()), true);
  assert.deepEqual(closed, ['confirm']);
  assert.equal(stack.handleKeyDown(key()), true);
  assert.deepEqual(closed, ['confirm', 'settings']);
  assert.equal(stack.size(), 0);
});

test('with layers open, Escape never reaches the game; without them it passes through', () => {
  const stack = createLayerStack();
  const free = key();
  assert.equal(stack.handleKeyDown(free), false);
  assert.equal(free.stopped, false);

  const remove = stack.push(() => {});
  const blocked = key();
  stack.handleKeyDown(blocked);
  assert.deepEqual([blocked.prevented, blocked.stopped], [true, true]);
  remove();
  assert.equal(stack.size(), 0);
});

test('held Escape (repeat), IME composition and other keys do not dismiss', () => {
  const stack = createLayerStack();
  let count = 0;
  stack.push(() => count++);
  stack.handleKeyDown(key('Escape', { repeat: true }));
  stack.handleKeyDown(key('Escape', { isComposing: true }));
  stack.handleKeyDown(key('Enter'));
  assert.equal(count, 0);
});

test('a layer that refuses to close (e.g. asks to save) stays on top', () => {
  const stack = createLayerStack();
  const calls = [];
  stack.push(() => calls.push('bottom'));
  stack.push(() => calls.push('guarded')); // does not remove itself
  stack.handleKeyDown(key());
  stack.handleKeyDown(key());
  assert.deepEqual(calls, ['guarded', 'guarded']);
});

test('removing a layer out of order keeps the rest intact', () => {
  const stack = createLayerStack();
  const calls = [];
  stack.push(() => calls.push('a'));
  const removeB = stack.push(() => calls.push('b'));
  stack.push(() => calls.push('c'));
  removeB();
  removeB(); // idempotent
  assert.equal(stack.size(), 2);
  stack.handleKeyDown(key());
  assert.deepEqual(calls, ['c']);
});
