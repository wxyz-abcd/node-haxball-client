import test from 'node:test';
import assert from 'node:assert/strict';
import { getRoomSession } from '../src/features/game/roomSession.js';

const API = { Impl: { Core: { Team: { byId: { 1: { name: 'Red' }, 2: { name: 'Blue' } } } } } };
const defaultNotices = [
  'Controls:',
  'Move: WASD or Arrows',
  'Kick: X, Space, Ctrl',
  'View: Numbers 1 to 7',
  'Extrapolation set to 0 msec',
].map((content) => ({ type: 0, content, className: 'notice' }));

function createRoom() {
  const players = [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }];
  return { players, getPlayer: (id) => players.find((player) => player.id === id) };
}

test('messages received before UI subscription remain ordered with live and local messages', () => {
  const room = createRoom();
  const session = getRoomSession(room, API);
  room.onAfterAnnouncement('Welcome', 0xff0000, 1, 2);
  room.onAfterPlayerChat(1, 'Hello');
  const initialSnapshot = session.getSnapshot();
  let notifications = 0;
  const unsubscribe = session.subscribe(() => notifications++);
  room.onAfterAnnouncement('Live', -1, 0, 0);
  session.notice('Local notice');

  assert.deepEqual(session.getSnapshot().map((row) => row.content), [
    ...defaultNotices.map((row) => row.content),
    'Welcome', 'Alice: Hello', 'Live', 'Local notice',
  ]);
  assert.deepEqual(initialSnapshot, [
    ...defaultNotices,
    { type: 1, content: 'Welcome', color: 0xff0000, font: 1 },
    { type: 0, content: 'Alice: Hello' },
  ]);
  assert.equal(notifications, 2);
  unsubscribe();
  room.onAfterPlayerChat(2, 'After unmount');
  assert.equal(notifications, 2);
  assert.equal(session.getSnapshot().at(-1).content, 'Bob: After unmount');
});

test('UI subscriptions can be replaced without replacing callbacks or duplicating history', () => {
  const room = createRoom();
  const session = getRoomSession(room, API);
  const callback = room.onAfterGameStart;
  let events = 0;
  const unsubscribe = session.subscribeEvents({ onAfterGameStart: () => events++ });
  room.onAfterGameStart(0);
  unsubscribe();
  room.onAfterGameStart(0);
  const sameSession = getRoomSession(room, API);
  const unsubscribeAgain = sameSession.subscribeEvents({ onAfterGameStart: () => events++ });
  room.onAfterGameStart(1);

  assert.equal(sameSession, session);
  assert.equal(room.onAfterGameStart, callback);
  assert.equal(events, 2);
  assert.deepEqual(session.getSnapshot().map((row) => row.content), [
    ...defaultNotices.map((row) => row.content),
    'Game started', 'Game started', 'Game started by Alice',
  ]);
  unsubscribeAgain();
});

test('headless-host actions produce notices and auto teams supports one or two players', () => {
  const room = createRoom();
  const session = getRoomSession(room, API);
  room.onAfterPlayerAdminChange(1, true, 0);
  room.onAfterPlayerAdminChange(1, false, 2);
  room.onAfterPlayerTeamChange(1, 1, 0);
  room.onAfterAutoTeams(1, 1, 2, 2, 0);
  room.onAfterAutoTeams(1, 1, null, null, 0);
  room.onAfterGamePauseChange(true, 0);
  room.onAfterGamePauseChange(false, 2);
  room.onAfterGameStop(0);
  room.onAfterTeamsLockChange(false, 0);
  room.onAfterStadiumChange({ name: 'Classic' }, 0);
  room.onAfterScoreLimitChange(3, 0);
  room.onAfterTimeLimitChange(5, 0);
  room.onAfterPlayerLeave(room.players[0], '', true, 0);

  assert.deepEqual(session.getSnapshot().map((row) => row.content), [
    ...defaultNotices.map((row) => row.content),
    'Alice was given admin rights',
    "Alice's admin rights were taken away by Bob",
    'Alice was moved to Red',
    'Alice was moved to Red',
    'Bob was moved to Blue',
    'Alice was moved to Red',
    'Game paused',
    'Game resumed by Bob',
    'Game stopped',
    'Teams were unlocked',
    'Stadium changed to "Classic"',
    'Score limit set to 3',
    'Time limit set to 5',
    'Alice was banned',
  ]);
});

test('history is bounded and isolated between room connections', () => {
  const room = createRoom();
  const session = getRoomSession(room, API);
  for (let i = 0; i < 205; i++) room.onAfterAnnouncement(String(i), -1, 0);
  assert.equal(session.getSnapshot().length, 200);
  assert.equal(session.getSnapshot()[0].content, '5');
  assert.equal(session.getSnapshot().at(-1).content, '204');
  assert.deepEqual(getRoomSession(createRoom(), API).getSnapshot(), defaultNotices);
});

test('default notices use configured extrapolation and are only added once per room', () => {
  const room = createRoom();
  const session = getRoomSession(room, API, { extrapolation: 40 });
  assert.deepEqual(session.getSnapshot(), [
    ...defaultNotices.slice(0, 4),
    { type: 0, content: 'Extrapolation set to 40 msec', className: 'notice' },
  ]);
  getRoomSession(room, API, { extrapolation: 100 });
  assert.equal(session.getSnapshot().length, 5);
  assert.equal(session.getSnapshot().at(-1).content, 'Extrapolation set to 40 msec');
});

test('team change notices work with an API that has no Impl (sandbox wrapper)', () => {
  const room = createRoom();
  const session = getRoomSession(room, { Callback: {} });
  assert.doesNotThrow(() => room.onAfterPlayerTeamChange(1, 1, null));
  assert.equal(session.getSnapshot().at(-1).content, 'Alice was moved to team 1');
});

test('replay sessions start without the controls help and can be cleared when rewinding', () => {
  const room = createRoom();
  const session = getRoomSession(room, API, { showControls: false });
  assert.deepEqual(session.getSnapshot(), []);
  room.onAfterPlayerChat(1, 'Hello');
  let notifications = 0;
  session.subscribe(() => notifications++);
  session.clear();
  assert.deepEqual(session.getSnapshot(), []);
  assert.equal(notifications, 1);
  room.onAfterPlayerChat(2, 'Again');
  assert.deepEqual(session.getSnapshot().map((row) => row.content), ['Bob: Again']);
});
