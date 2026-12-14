import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import spanish from '../src/i18n/spanish.js';
import portuguese from '../src/i18n/portuguese.js';
import turkish from '../src/i18n/turkish.js';
import { setLanguage, t } from '../src/i18n/index.js';

const DICTIONARIES = { spanish, portuguese, turkish };
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');

// Every literal passed to t("...") in src/.
function usedKeys(dir = SRC, keys = new Set()) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) usedKeys(file, keys);
    else if (/\.jsx?$/.test(entry.name)) {
      const source = fs.readFileSync(file, 'utf8');
      for (const match of source.matchAll(/\bt\(\s*("(?:[^"\\]|\\.)*")/g)) keys.add(JSON.parse(match[1]));
    }
  }
  return keys;
}

const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort();

test('every UI text has a translation with the same placeholders in each language', () => {
  const keys = [...usedKeys()];
  assert.ok(keys.length > 100, `only found ${keys.length} texts`);
  for (const [language, dictionary] of Object.entries(DICTIONARIES)) {
    assert.deepEqual(keys.filter((key) => !(key in dictionary)), [], `${language} is missing texts`);
    for (const [key, value] of Object.entries(dictionary)) {
      assert.deepEqual(placeholders(value), placeholders(key), `${language}: ${key}`);
    }
  }
});

test('t translates, fills placeholders and falls back to English', () => {
  setLanguage('spanish');
  assert.equal(t('Leave room?'), '¿Salir de la sala?');
  assert.equal(t('by {author}', { author: 'cono' }), 'por cono');
  assert.equal(t('Not a known text'), 'Not a known text');
  setLanguage('english');
  assert.equal(t('Leave room?'), 'Leave room?');
});
