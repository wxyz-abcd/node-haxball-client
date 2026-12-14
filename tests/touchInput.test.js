import test from 'node:test';
import assert from 'node:assert/strict';
import { directionBits, UP, DOWN, LEFT, RIGHT } from '../src/features/game/components/touchInput.js';

test('the joystick maps its offset to one of 8 directions, with a dead zone in the middle', () => {
  assert.equal(directionBits(0, 0), 0);
  assert.equal(directionBits(10, -5), 0, 'inside the dead zone');
  assert.equal(directionBits(0, -60), UP);
  assert.equal(directionBits(0, 60), DOWN);
  assert.equal(directionBits(-60, 0), LEFT);
  assert.equal(directionBits(60, 0), RIGHT);
  assert.equal(directionBits(40, -40), UP | RIGHT);
  assert.equal(directionBits(-40, 40), DOWN | LEFT);
  assert.equal(directionBits(60, -15), RIGHT, 'about 14° off the axis is still straight right');
  assert.equal(directionBits(60, -30), UP | RIGHT, 'about 27° off the axis is a diagonal');
});
