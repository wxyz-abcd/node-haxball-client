import test from 'node:test';
import assert from 'node:assert/strict';
import {
  slugifyThemeName, uniqueThemeId, uniqueThemeName, nextDefaultThemeName,
  sanitizeThemeVariables, parseThemeFile, planThemeImport, themeExportFileName,
} from '../src/themes/themeIds.js';
import { BUILTIN_THEMES } from '../src/themes/themes.js';

const mine = (id, name, variables = { '--bg-primary': '#111' }) => ({ id, name, builtIn: false, variables });
const fileOf = (t) => JSON.stringify({ id: t.id, name: t.name, variables: t.variables });

test('ids are slugs and never collide', () => {
  assert.equal(slugifyThemeName('  Mi Tema Azúl! '), 'mi_tema_azul');
  assert.equal(uniqueThemeId('My Theme', []), 'my_theme');
  assert.equal(uniqueThemeId('My Theme', ['my_theme', 'my_theme_2']), 'my_theme_3');
  assert.equal(uniqueThemeId('テーマ', []), 'theme', 'names without latin characters still get an id');
});

test('names get a numeric suffix when taken', () => {
  assert.equal(uniqueThemeName('Dark', ['Classic']), 'Dark');
  assert.equal(uniqueThemeName('Dark', ['dark', 'Dark (2)']), 'Dark (3)');
  assert.equal(uniqueThemeName('Dark (2)', ['Dark (2)']), 'Dark (3)');
  assert.equal(nextDefaultThemeName(['Classic']), 'My Theme');
  assert.equal(nextDefaultThemeName(['My Theme', 'My Theme 2']), 'My Theme 3');
});

test('importing a theme with a taken id adds it instead of replacing', () => {
  const existing = { ...BUILTIN_THEMES, my_theme: mine('my_theme', 'My Theme') };
  const friend = parseThemeFile(fileOf(mine('my_theme', 'My Theme', { '--bg-primary': '#f00' })));
  const plan = planThemeImport(friend, existing);
  assert.equal(plan.status, 'imported');
  assert.equal(plan.theme.id, 'my_theme_2');
  assert.equal(plan.theme.name, 'My Theme (2)');
  assert.equal(plan.renamed, true);
  assert.equal(existing.my_theme.variables['--bg-primary'], '#111', 'the existing theme is untouched');
});

test('re-importing an identical theme reuses it', () => {
  const existing = { my_theme: mine('my_theme', 'My Theme') };
  const plan = planThemeImport(parseThemeFile(fileOf(existing.my_theme)), existing);
  assert.deepEqual([plan.status, plan.theme.id], ['existing', 'my_theme']);
});

test('every built-in theme survives export and import, and repeated imports never overwrite', () => {
  let existing = { ...BUILTIN_THEMES };
  for (const theme of Object.values(BUILTIN_THEMES)) {
    const parsed = parseThemeFile(fileOf(theme));
    assert.deepEqual(parsed.variables, Object.fromEntries(Object.entries(theme.variables).map(([k, v]) => [k, String(v)])), theme.id);
    const first = planThemeImport(parsed, existing);
    assert.equal(first.status, 'imported');
    assert.ok(!BUILTIN_THEMES[first.theme.id], 'a built-in id is never reused');
    existing = { ...existing, [first.theme.id]: first.theme };
    assert.equal(planThemeImport(parsed, existing).status, 'existing');
  }
});

test('invalid files are rejected with a readable reason', () => {
  assert.throws(() => parseThemeFile('nope'), /not valid JSON/);
  assert.throws(() => parseThemeFile('{"variables":{"--a":"#fff"}}'), /no name/);
  assert.throws(() => parseThemeFile('{"name":"x","variables":{"color":"red"}}'), /no colors/);
});

test('only CSS custom properties with safe values are kept', () => {
  assert.deepEqual(sanitizeThemeVariables({
    '--ok': '#fff',
    '--num': 3,
    'background': 'red',
    '--inject': 'red; } body { display: none',
    '--obj': { a: 1 },
  }), { '--ok': '#fff', '--num': '3' });
  assert.equal(sanitizeThemeVariables([]), null);
});

test('export file names come from the theme name', () => {
  assert.equal(themeExportFileName({ id: 'my_theme_2', name: 'Night Blue' }), 'night_blue.json');
});
