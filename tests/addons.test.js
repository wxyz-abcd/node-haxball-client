import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  patchAddonPrototypes, evaluateAddon, describeAddon, isAllowedIn,
  instantiateForRoom, createAddonInstance, isPersistable, getVariableDefs,
} from '../src/features/plugins/addons.js';

const require = createRequire(import.meta.url);
const API = require('node-haxball')();
patchAddonPrototypes(API);

const pluginSource = (name, flags, extra = '') => `module.exports = function(API){
  Object.setPrototypeOf(this, API.Plugin.prototype);
  API.Plugin.call(this, ${JSON.stringify(name)}, true, { version: "1", author: "me", description: "d", allowFlags: ${flags} });
  this.defineVariable({ name: "count", type: API.VariableType.Integer, value: 3, range: { min: 0, max: 10 } });
  this.defineVariable({ name: "label", type: API.VariableType.String, value: "hi", description: "a label" });
  this.defineVariable({ name: "go", type: API.VariableType.Void, value: () => 1 });
  ${extra}
};`;

const entryFor = (code, kind = 'plugin', file = 'x.js') => {
  const Factory = evaluateAddon(code, file, require);
  return { kind, file, Factory, ...describeAddon(Factory, API, kind) };
};

test('metadata and variable definitions survive the API dropping them', () => {
  const entry = entryFor(pluginSource('p', 'API.AllowFlags.CreateRoom'));
  assert.equal(entry.name, 'p');
  assert.deepEqual(entry.metadata, { version: '1', author: 'me', description: 'd', allowFlags: 2 });
  assert.equal(entry.defaultActive, true);
  assert.deepEqual(entry.variables.map((v) => v.name), ['active', 'count', 'label', 'go']);
  const count = entry.variables.find((v) => v.name === 'count');
  assert.deepEqual([count.type, count.value, count.range.max], [API.VariableType.Integer, 3, 10]);
  assert.equal(entry.variables.find((v) => v.name === 'label').description, 'a label');
});

test('evaluateAddon rejects files that do not export a factory', () => {
  assert.throws(() => evaluateAddon('module.exports = 5;', 'bad.js', require), /must export a function/);
  assert.throws(() => evaluateAddon('this is not js', 'bad.js', require), SyntaxError);
});

test('describeAddon refuses a library loaded as a plugin', () => {
  const lib = readFileSync('public/addons/libraries/commands.js', 'utf8');
  assert.throws(() => entryFor(lib, 'plugin'), /not a Plugin/);
  assert.equal(entryFor(lib, 'library').name, 'commands');
});

test('allowFlags decide where a plugin is available', () => {
  const hostOnly = { allowFlags: API.AllowFlags.CreateRoom };
  assert.equal(isAllowedIn(hostOnly, API, 'create'), true);
  assert.equal(isAllowedIn(hostOnly, API, 'join'), false);
  assert.equal(isAllowedIn({}, API, 'join'), true);
});

test('room instances are fresh, disabled by default and restore saved variables', () => {
  const registry = {
    plugins: [
      entryFor(pluginSource('both', 'API.AllowFlags.CreateRoom|API.AllowFlags.JoinRoom')),
      entryFor(pluginSource('host', 'API.AllowFlags.CreateRoom')),
      { kind: 'plugin', name: 'broken', error: 'boom' },
    ],
    libraries: [],
  };
  const state = { plugins: { both: { enabled: true, vars: { count: 7, label: 42, go: 'x', missing: 1 } } } };

  const join = instantiateForRoom(registry, API, 'join', state);
  assert.deepEqual(join.plugins.map((p) => p.name), ['both']);
  const [both] = join.plugins;
  assert.equal(both.active, true);
  assert.equal(both.count, 7);
  assert.equal(both.label, 'hi', 'a value of the wrong type is ignored');
  assert.equal(typeof both.go, 'function', 'Void variables are never overwritten');

  const create = instantiateForRoom(registry, API, 'create', state);
  assert.deepEqual(create.plugins.map((p) => [p.name, p.active]), [['both', true], ['host', false]]);
  assert.notEqual(create.plugins[0], both, 'every room gets its own instance');
  assert.equal(getVariableDefs(both).length, 4);
});

test('only data variables are persisted', () => {
  const T = API.VariableType;
  assert.equal(isPersistable({ name: 'count', type: T.Integer, value: 1 }, T), true);
  assert.equal(isPersistable({ name: 'active', type: T.Boolean, value: true }, T), false);
  assert.equal(isPersistable({ name: 'go', type: T.Void, value: () => {} }, T), false);
});

test('every bundled addon loads, and bundled plugins start disabled', () => {
  const manifest = JSON.parse(readFileSync('public/addons/manifest.json', 'utf8'));
  for (const [folder, kind] of [['plugins', 'plugin'], ['libraries', 'library']]) {
    assert.deepEqual([...manifest[folder]].sort(), readdirSync(`public/addons/${folder}`).filter((f) => f.endsWith('.js')).sort());
    for (const file of manifest[folder]) {
      const entry = entryFor(readFileSync(`public/addons/${folder}/${file}`, 'utf8'), kind, file);
      assert.ok(entry.name, file);
      if (kind === 'plugin') assert.equal(createAddonInstance(entry, API, undefined).active, false, file);
    }
  }
});

test('commandsHandler runs commands registered in the commands library and hides them from chat', () => {
  const lib = createAddonInstance(entryFor(readFileSync('public/addons/libraries/commands.js', 'utf8'), 'library'), API);
  const handler = createAddonInstance(entryFor(readFileSync('public/addons/plugins/commandsHandler.js', 'utf8')), API);
  const calls = [];
  const errors = [];
  Object.defineProperty(lib, 'room', { value: { players: [] } });
  lib.initialize();
  lib.add({ name: 'ping', parameters: [], minParameterCount: 0, helpText: '', callback: (params, byId) => calls.push(byId) });
  lib.announceError = (msg) => errors.push(msg);
  Object.defineProperty(handler, 'room', { value: { librariesMap: { commands: lib } } });

  const chat = (text) => handler.onOperationReceived(API.OperationType.SendChat, { text, byId: 4 });
  assert.equal(chat('hello'), true);
  assert.equal(chat('!ping'), false);
  assert.deepEqual(calls, [4]);
  assert.equal(chat('!nope'), false);
  assert.match(errors[0], /Unknown command: 'nope'/);
});
