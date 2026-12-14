import test from 'node:test';
import assert from 'node:assert/strict';
import { keyLabel, normalizeKeys } from '../src/features/plugins/keyNames.js';

test('key codes get short names for the plugin settings', () => {
  assert.equal(keyLabel('KeyC'), 'C');
  assert.equal(keyLabel('Digit1'), '1');
  assert.equal(keyLabel('Numpad0'), 'Num 0');
  assert.equal(keyLabel('ShiftLeft'), 'Shift (L)');
  assert.equal(keyLabel('ControlRight'), 'Ctrl (R)');
  assert.equal(keyLabel('ArrowUp'), '↑');
  assert.equal(keyLabel('F8'), 'F8');
  assert.equal(keyLabel('MediaPlayPause'), 'MediaPlayPause', 'unknown codes are shown as they are');
});

test('a Keys value is always an array, even when an old plugin saved one key as text', () => {
  assert.deepEqual(normalizeKeys(['F8', 'KeyC']), ['F8', 'KeyC']);
  assert.deepEqual(normalizeKeys('F8'), ['F8']);
  assert.deepEqual(normalizeKeys(''), []);
  assert.deepEqual(normalizeKeys(null), []);
  assert.deepEqual(normalizeKeys(['F8', 3, '']), ['F8']);
});
