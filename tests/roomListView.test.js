import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultDescending, filterAndSortRooms } from '../src/features/rooms/roomListView.js';

const room = (name, players, password, dist) => ({ id: name, data: { name, players, password }, dist });
const ROOMS = [
  room('Futsal x4', 8, false, 300),
  room('alpha', 2, true, 50),
  room('Beta', 8, false, 10),
  room('Zeta 3v3', 0, true, 1500),
];
const names = (rooms) => rooms.map((r) => r.data.name);

test('by default the nearest rooms come first', () => {
  assert.deepEqual(names(filterAndSortRooms(ROOMS)), ['Beta', 'alpha', 'Futsal x4', 'Zeta 3v3']);
});

test('the distance filter keeps rooms up to that many km, 0 keeps all', () => {
  assert.deepEqual(names(filterAndSortRooms(ROOMS, { maxDistance: 200 })), ['Beta', 'alpha']);
  assert.equal(filterAndSortRooms(ROOMS, { maxDistance: 0 }).length, 4);
});

test('sorts by name ignoring case, by players and by password, ties by distance', () => {
  assert.deepEqual(names(filterAndSortRooms(ROOMS, { sortBy: 'name' })), ['alpha', 'Beta', 'Futsal x4', 'Zeta 3v3']);
  assert.deepEqual(names(filterAndSortRooms(ROOMS, { sortBy: 'players', descending: true })), ['Beta', 'Futsal x4', 'alpha', 'Zeta 3v3']);
  assert.deepEqual(names(filterAndSortRooms(ROOMS, { sortBy: 'pass' })), ['Beta', 'Futsal x4', 'alpha', 'Zeta 3v3']);
  assert.deepEqual(names(filterAndSortRooms(ROOMS, { sortBy: 'distance', descending: true })), ['Zeta 3v3', 'Futsal x4', 'alpha', 'Beta']);
});

test('search and distance filter combine, and players sorts busiest first when chosen', () => {
  assert.deepEqual(names(filterAndSortRooms(ROOMS, { search: 'ZETA', maxDistance: 1000 })), []);
  assert.deepEqual(names(filterAndSortRooms(ROOMS, { search: 'a', maxDistance: 1000 })), ['Beta', 'alpha', 'Futsal x4']);
  assert.equal(defaultDescending('players'), true);
  assert.equal(defaultDescending('name'), false);
});

test('does not reorder the list it was given', () => {
  const copy = [...ROOMS];
  filterAndSortRooms(ROOMS, { sortBy: 'name' });
  assert.deepEqual(ROOMS, copy);
});
