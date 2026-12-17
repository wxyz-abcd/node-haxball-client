import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emit, getButtonsSnapshot, getChatCommands, hasOverlays, drawOverlays, isRunning, runChatCommand,
  setHost, startClientPlugin, stopClientPlugin, syncClientPlugins,
  handleKeyEvent, getToastsSnapshot, isHudHidden, setCurrentRoom, setRoute, frameRendered, pingChanged,
  getPlayerAvatarUrl, playerLeftRoom, getDiscColor, getDiscTexture,
} from '../src/features/plugins/clientPlugins.js';

// A keyboard event as handleKeyEvent sees it.
function key(code, { type = 'keydown', target = { tagName: 'CANVAS' }, ...rest } = {}) {
  return {
    type, code, target, repeat: false, ctrlKey: false, altKey: false, metaKey: false,
    prevented: false, stopped: false,
    preventDefault() { this.prevented = true; },
    stopPropagation() { this.stopped = true; },
    ...rest,
  };
}

test('a client plugin gets events while it runs, and nothing after it stops', () => {
  const seen = [];
  startClientPlugin('A', (app) => {
    app.on('joinFailed', (e) => seen.push(e.reason));
  });
  emit('joinFailed', { reason: 'full' });
  stopClientPlugin('A');
  emit('joinFailed', { reason: 'other' });
  assert.deepEqual(seen, ['full']);
  assert.equal(isRunning('A'), false);
});

test('auto join: a plugin can retry a join that failed because the room was full', () => {
  let retries = 0;
  startClientPlugin('AutoJoin', (app) => app.on('joinFailed', (e) => { if (e.reason === 'full') e.retry(); }));
  emit('joinFailed', { reason: 'full', retry: () => retries++ });
  emit('joinFailed', { reason: 'banned', retry: () => retries++ });
  stopClientPlugin('AutoJoin');
  assert.equal(retries, 1);
});

test('buttons, chat commands and overlays are removed with the plugin, and its cleanup runs', () => {
  let cleaned = false;
  startClientPlugin('B', (app) => {
    app.addButton({ place: 'roomList', label: 'Hi', onClick: () => {} });
    app.addChatCommand('/Hello', () => {}, { description: 'says hi' });
    app.addOverlay(() => {});
    return () => { cleaned = true; };
  });
  assert.equal(getButtonsSnapshot().length, 1);
  assert.deepEqual(getChatCommands(), [{ name: 'hello', description: 'says hi' }]);
  assert.equal(hasOverlays(), true);
  stopClientPlugin('B');
  assert.equal(cleaned, true);
  assert.equal(getButtonsSnapshot().length, 0);
  assert.deepEqual(getChatCommands(), []);
  assert.equal(hasOverlays(), false);
});

test('chat commands get the words after the name; unknown ones are left to the client', () => {
  const calls = [];
  startClientPlugin('C', (app) => app.addChatCommand('afk', (args, ctx) => calls.push([args, ctx.room])));
  assert.equal(runChatCommand('AFK', ['back', 'soon'], { room: 'r' }), true);
  assert.equal(runChatCommand('nope', [], {}), false);
  stopClientPlugin('C');
  assert.deepEqual(calls, [[['back', 'soon'], 'r']]);
});

test('errors in a plugin never reach the client', (t) => {
  t.mock.method(console, 'error', () => {});
  assert.equal(startClientPlugin('Broken', () => { throw new Error('boom'); }), false);
  assert.equal(isRunning('Broken'), false);
  const after = [];
  startClientPlugin('Thrower', (app) => {
    app.on('roomLeft', () => { throw new Error('boom'); });
    app.addOverlay(() => { throw new Error('boom'); });
  });
  startClientPlugin('Fine', (app) => app.on('roomLeft', () => after.push('ok')));
  emit('roomLeft', {});
  const ctx = { save() {}, restore() {} };
  drawOverlays({ ctx });
  assert.deepEqual(after, ['ok']);
  assert.equal(hasOverlays(), false, 'a failing overlay is removed');
  stopClientPlugin('Thrower');
  stopClientPlugin('Fine');
});

test('the API rejects unknown events, places and screens with a clear message', () => {
  startClientPlugin('D', (app) => {
    assert.throws(() => app.on('nope', () => {}), /Unknown event "nope"/);
    assert.throws(() => app.addButton({ place: 'menu', onClick() {} }), /place must be one of/);
    assert.throws(() => app.navigate('nowhere'), /Unknown screen/);
  });
  stopClientPlugin('D');
});

test('joinRoom and navigate go through the client router; variables and room list are readable', () => {
  const routes = [];
  setHost({ navigate: (path, options) => routes.push([path, options?.state?.password ?? null]) });
  emit('roomListLoaded', { rooms: [{ id: 'abc' }] });
  let app;
  startClientPlugin('E', (a) => { app = a; }, () => ({ delayMs: 3000 }));
  app.joinRoom('abc', { password: 'pw' });
  app.navigate('roomList');
  assert.deepEqual(routes, [['/JoinRoom/abc', 'pw'], ['/RoomList', null]]);
  assert.deepEqual(app.getRoomList(), [{ id: 'abc' }]);
  assert.deepEqual(app.variables, { delayMs: 3000 });
  stopClientPlugin('E');
});

test('sync runs the client part of enabled plugins only, and restarts it when the file is reloaded', () => {
  const starts = [];
  const v1 = () => { starts.push('v1'); };
  const v2 = () => { starts.push('v2'); };
  const entries = [{ name: 'P', client: v1 }, { name: 'Q', client: () => starts.push('q') }, { name: 'R', client: null }];
  const enabled = new Set(['P']);
  syncClientPlugins(entries, (e) => enabled.has(e.name), () => ({}));
  syncClientPlugins(entries, (e) => enabled.has(e.name), () => ({}));
  assert.deepEqual(starts, ['v1'], 'already running: not started twice');
  entries[0].client = v2;
  syncClientPlugins(entries, (e) => enabled.has(e.name), () => ({}));
  enabled.clear();
  syncClientPlugins(entries, (e) => enabled.has(e.name), () => ({}));
  assert.deepEqual(starts, ['v1', 'v2']);
  assert.equal(isRunning('P'), false);
});

test('hotkeys: codes, arrays or a variable read on every press; not while typing, repeating or with Ctrl', () => {
  const pressed = [];
  let vars = { toggleKeys: ['F7'] };
  startClientPlugin('H', (app) => {
    app.addHotkey('toggleKeys', (e) => pressed.push('var:' + e.code));
    app.addHotkey(['KeyV', 'KeyB'], (e) => pressed.push('arr:' + e.code));
    app.addHotkey('F9', (e) => pressed.push('code:' + e.code));
  }, () => vars);
  handleKeyEvent(key('F7'));
  handleKeyEvent(key('KeyB'));
  handleKeyEvent(key('F9'));
  handleKeyEvent(key('KeyV', { target: { tagName: 'INPUT' } }));
  handleKeyEvent(key('KeyV', { repeat: true }));
  handleKeyEvent(key('KeyV', { ctrlKey: true }));
  handleKeyEvent(key('KeyV', { type: 'keyup' }));
  vars = { toggleKeys: ['F6'] };
  handleKeyEvent(key('F7'));
  handleKeyEvent(key('F6'));
  stopClientPlugin('H');
  handleKeyEvent(key('F6'));
  assert.deepEqual(pressed, ['var:F7', 'arr:KeyB', 'code:F9', 'var:F6']);
});

test('blocked keys never reach the game, except while typing; a plain hotkey does not block', () => {
  startClientPlugin('Block', (app) => {
    app.blockKey('KeyP');
    app.addHotkey('KeyO', () => {});
  });
  const down = key('KeyP'), up = key('KeyP', { type: 'keyup' }), typing = key('KeyP', { target: { tagName: 'TEXTAREA' } });
  const other = key('KeyO');
  [down, up, typing, other].forEach(handleKeyEvent);
  assert.equal(down.stopped && down.prevented, true);
  assert.equal(up.stopped, true);
  assert.equal(typing.stopped, false);
  assert.equal(other.stopped, false);
  stopClientPlugin('Block');
  const after = key('KeyP');
  handleKeyEvent(after);
  assert.equal(after.stopped, false);
});

test('a failing hotkey is logged and the others still run', (t) => {
  t.mock.method(console, 'error', () => {});
  const ran = [];
  startClientPlugin('K1', (app) => app.addHotkey('F2', () => { throw new Error('boom'); }));
  startClientPlugin('K2', (app) => app.addHotkey('F2', () => ran.push('ok')));
  handleKeyEvent(key('F2'));
  stopClientPlugin('K1');
  stopClientPlugin('K2');
  assert.deepEqual(ran, ['ok']);
});

test('toasts: shown, hidden by the plugin or when it stops, at most 3 at a time', () => {
  let app;
  startClientPlugin('T', (a) => { app = a; });
  const hide = app.toast('one', { duration: 0 });
  app.toast('two', { duration: 0 });
  assert.deepEqual(getToastsSnapshot().map((x) => x.text), ['one', 'two']);
  hide();
  assert.deepEqual(getToastsSnapshot().map((x) => x.text), ['two']);
  app.toast('3', { duration: 0 });
  app.toast('4', { duration: 0 });
  app.toast('5', { duration: 0 });
  assert.deepEqual(getToastsSnapshot().map((x) => x.text), ['3', '4', '5']);
  stopClientPlugin('T');
  assert.deepEqual(getToastsSnapshot(), []);
});

test('the HUD is hidden while any plugin asks for it', () => {
  let offA;
  startClientPlugin('HudA', (app) => { offA = app.hideHud(); });
  startClientPlugin('HudB', (app) => { app.hideHud(); });
  assert.equal(isHudHidden(), true);
  offA();
  assert.equal(isHudHidden(), true);
  stopClientPlugin('HudB');
  assert.equal(isHudHidden(), false);
  stopClientPlugin('HudA');
});

test('screen follows the route, and is "game" while in a room; screenChanged reports each change', () => {
  const changes = [];
  let app;
  startClientPlugin('S', (a) => {
    app = a;
    a.on('screenChanged', (e) => changes.push(`${e.previous}>${e.screen}`));
  });
  setRoute('/RoomList');
  setRoute('/JoinRoom/abc');
  const canvas = {};
  setCurrentRoom({ name: 'room' }, canvas);
  assert.equal(app.screen, 'game');
  assert.equal(app.gameCanvas, canvas);
  setCurrentRoom(null);
  assert.equal(app.gameCanvas, null);
  setRoute('/RoomList');
  setRoute('/RoomList');
  setRoute('/');
  stopClientPlugin('S');
  assert.deepEqual(changes, ['nickname>roomList', 'roomList>joining', 'joining>game', 'game>joining', 'joining>roomList', 'roomList>nickname']);
});

test('stats: FPS per second, input lag over 10 presses, ping from the renderer; reset when leaving', () => {
  const pings = [];
  let app;
  startClientPlugin('St', (a) => {
    app = a;
    a.on('ping', (e) => pings.push(e));
  });
  setCurrentRoom({ name: 'room' });
  assert.deepEqual(app.stats, { fps: null, inputLag: null, ping: null, maxPing: null });
  for (let i = 0; i <= 60; i++) frameRendered(1000 + i * (1000 / 60), null);
  assert.equal(app.stats.fps, 60);
  for (let i = 1; i <= 10; i++) frameRendered(5000 + i * 100 + 20, 5000 + i * 100);
  assert.equal(app.stats.inputLag, 20);
  pingChanged(-1, 45, 80);
  assert.deepEqual(pings, [{ ping: -1, median: 45, max: 80 }]);
  assert.equal(app.stats.ping, 45);
  assert.equal(app.stats.maxPing, 80);
  setCurrentRoom(null);
  assert.deepEqual(app.stats, { fps: null, inputLag: null, ping: null, maxPing: null });
  stopClientPlugin('St');
});

test('addHotkey rejects keys it cannot read', () => {
  startClientPlugin('Bad', (app) => {
    assert.throws(() => app.addHotkey(42, () => {}), /keys must be/);
    assert.throws(() => app.addHotkey('F1', 'nope'), /run must be a function/);
  });
  stopClientPlugin('Bad');
});

test('setPlayerAvatar: pictures for players of the current room, gone with the player, the room or the plugin', () => {
  let app;
  setCurrentRoom({ name: 'room' });
  startClientPlugin('Av', (a) => { app = a; });
  app.setPlayerAvatar(3, 'https://example.com/a.gif');
  app.setPlayerAvatar(4, new Uint8Array([1, 2, 3]));
  assert.equal(getPlayerAvatarUrl(3), 'https://example.com/a.gif');
  assert.match(getPlayerAvatarUrl(4), /^blob:/);
  assert.throws(() => app.setPlayerAvatar(5, 'file:///C:/x.gif'), /URL must be/);
  assert.throws(() => app.setPlayerAvatar('x', 'https://example.com/a.gif'), /player id/);

  // Another plugin cannot take a player's picture.
  startClientPlugin('Other', (a) => {
    assert.throws(() => a.setPlayerAvatar(3, 'https://example.com/b.gif'), /already has a picture from Av/);
  });
  stopClientPlugin('Other');

  playerLeftRoom(3);
  assert.equal(getPlayerAvatarUrl(3), null);
  app.setPlayerAvatar(4, null);
  assert.equal(getPlayerAvatarUrl(4), null);

  app.setPlayerAvatar(6, 'https://example.com/c.gif');
  setCurrentRoom({ name: 'another room' });
  assert.equal(getPlayerAvatarUrl(6), null);

  app.setPlayerAvatar(7, 'https://example.com/d.gif');
  stopClientPlugin('Av');
  assert.equal(getPlayerAvatarUrl(7), null);
  setCurrentRoom(null);
});

test('setDiscColor: colors for discs of the current room, gone with the room or the plugin', () => {
  let app;
  setCurrentRoom({ name: 'room' });
  startClientPlugin('Ball', (a) => { app = a; });
  assert.equal(getDiscColor(0), null);
  app.setDiscColor(0, 0xff8800);
  assert.equal(getDiscColor(0), 0xff8800);
  app.setDiscColor(0, -1);
  assert.equal(getDiscColor(0), -1);
  assert.throws(() => app.setDiscColor(0, 0x1000000), /color must be/);
  assert.throws(() => app.setDiscColor(0, '#fff'), /color must be/);
  assert.throws(() => app.setDiscColor(-1, 0), /disc index/);

  startClientPlugin('Other', (a) => {
    assert.throws(() => a.setDiscColor(0, 0), /already has a color from Ball/);
  });
  stopClientPlugin('Other');

  app.setDiscColor(0, null);
  assert.equal(getDiscColor(0), null);

  app.setDiscColor(0, 0x00ff00);
  setCurrentRoom({ name: 'another room' });
  assert.equal(getDiscColor(0), null);

  app.setDiscColor(0, 0x00ff00);
  stopClientPlugin('Ball');
  assert.equal(getDiscColor(0), null);
  setCurrentRoom(null);
});

test('setDiscTexture: pictures or painted textures for discs of the current room', () => {
  let app;
  setCurrentRoom({ name: 'room' });
  startClientPlugin('Tex', (a) => { app = a; });
  app.setDiscTexture(0, 'https://example.com/ball.png');
  assert.deepEqual(getDiscTexture(0), { url: 'https://example.com/ball.png' });
  app.setDiscTexture(1, new Uint8Array([1, 2, 3]));
  assert.match(getDiscTexture(1).url, /^blob:/);
  assert.throws(() => app.setDiscTexture(0, 'file:///C:/ball.png'), /URL must be/);
  assert.throws(() => app.setDiscTexture(0, 42), /source must be/);
  assert.throws(() => app.setDiscTexture(0, () => {}, { size: 4096 }), /size must be/);

  // A paint function gets the canvas of every frame; one that throws is removed.
  const frames = [];
  app.setDiscTexture(0, (ctx, frame) => frames.push(frame.size), { size: 64 });
  const painted = getDiscTexture(0);
  assert.equal(painted.size, 64);
  painted.paint({}, { size: 64 });
  assert.deepEqual(frames, [64]);
  app.setDiscTexture(0, () => { throw new Error('boom'); });
  const errors = [];
  const consoleError = console.error;
  console.error = (...args) => errors.push(args);
  getDiscTexture(0).paint({}, { size: 128 });
  console.error = consoleError;
  assert.equal(getDiscTexture(0), null);
  assert.equal(errors.length, 1);

  startClientPlugin('Other', (a) => {
    assert.throws(() => a.setDiscTexture(1, 'https://example.com/x.png'), /already has a texture from Tex/);
  });
  stopClientPlugin('Other');

  app.setDiscTexture(1, null);
  assert.equal(getDiscTexture(1), null);

  app.setDiscTexture(0, 'https://example.com/ball.png');
  setCurrentRoom({ name: 'another room' });
  assert.equal(getDiscTexture(0), null);

  app.setDiscTexture(0, 'https://example.com/ball.png');
  stopClientPlugin('Tex');
  assert.equal(getDiscTexture(0), null);
  setCurrentRoom(null);
});

test('getMyAvatar gives what the client provides, or null when that fails', async () => {
  let app;
  startClientPlugin('Me', (a) => { app = a; });
  setHost({ getMyAvatar: async () => 'blob' });
  assert.equal(await app.getMyAvatar(), 'blob');
  setHost({ getMyAvatar: async () => { throw new Error('no db'); } });
  assert.equal(await app.getMyAvatar(), null);
  setHost({ getMyAvatar: async () => null });
  stopClientPlugin('Me');
});
