import test from 'node:test';
import assert from 'node:assert/strict';
import { storageBackend } from '../src/features/plugins/addonFiles.js';

const memoryStorage = () => {
  const data = new Map();
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) };
};

test('the storage backend keeps addon files per folder', () => {
  const files = storageBackend(memoryStorage());
  assert.deepEqual(files.list('plugins'), []);
  files.write('plugins', 'a.js', 'A');
  files.write('libraries', 'b.js', 'B');
  assert.deepEqual(files.list('plugins'), ['a.js']);
  assert.deepEqual(files.list('libraries'), ['b.js']);
  assert.equal(files.read('plugins', 'a.js'), 'A');
  assert.ok(files.exists('plugins', 'a.js'));
  files.remove('plugins', 'a.js');
  assert.ok(!files.exists('plugins', 'a.js'));
  assert.throws(() => files.read('plugins', 'a.js'));
  assert.equal(files.canOpenFolder, false);
});

test('the storage backend remembers the offered bundled addons and has no Node require', () => {
  const storage = memoryStorage();
  storageBackend(storage).writeOffered(['plugins/clips.js']);
  assert.deepEqual(storageBackend(storage).readOffered(), ['plugins/clips.js']);
  assert.throws(() => storageBackend(storage).require('fs'), /not available/);
});
