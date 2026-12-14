import test from 'node:test';
import assert from 'node:assert/strict';
import { nearestZoomLevel, nextViewLevel, pinchZoom, ZOOM_LEVELS } from '../src/features/game/zoom.js';

test('a zoom value maps to the closest 1-7 level', () => {
  assert.equal(nearestZoomLevel(1), 1);
  assert.equal(nearestZoomLevel(1.6), 3);
  assert.equal(nearestZoomLevel(0.4), 1);
  assert.equal(nearestZoomLevel(9), 7);
});

test('pinching scales the starting zoom by the finger spread, within levels 1 to 7', () => {
  assert.equal(pinchZoom(1.5, 100, 150), 2.25);
  assert.equal(pinchZoom(1.5, 100, 10), ZOOM_LEVELS[1]);
  assert.equal(pinchZoom(2, 100, 1000), ZOOM_LEVELS[7]);
  assert.equal(pinchZoom(2, 0, 50), 2);
});

test('the view button goes to the first view, or to the second one when already on the first', () => {
  assert.equal(nextViewLevel(ZOOM_LEVELS[1], 1, 3), 3);
  assert.equal(nextViewLevel(ZOOM_LEVELS[3], 1, 3), 1);
  assert.equal(nextViewLevel(ZOOM_LEVELS[5], 1, 3), 1);
});
