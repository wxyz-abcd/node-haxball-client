// Where the on-screen controls go (TouchControls) and how big they are; the user arranges them in
// TouchLayoutEditor. Saved in player.touch.layout as { [control]: { x, y, size } }: x and y are the
// control's center as a fraction of the controls area (0-1), so a layout fits any screen; size scales it.

export const CONTROLS = ["move", "kick", "view"];
export const MIN_SIZE = 0.5;
export const MAX_SIZE = 2.5;

// Without a saved layout the controls keep their classic spots: px from the nearest corners
// (the center of each control), the same on every screen.
const DEFAULT_SPOTS = {
  move: { left: 100, bottom: 100 },
  kick: { right: 88, bottom: 88 },
  view: { right: 114, bottom: 180 },
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

export function defaultLayout(width, height) {
  const layout = {};
  for (const control of CONTROLS) {
    const spot = DEFAULT_SPOTS[control];
    const x = spot.left != null ? spot.left : width - spot.right;
    const y = height - spot.bottom;
    layout[control] = { x: clamp(x / width, 0, 1), y: clamp(y / height, 0, 1), size: 1 };
  }
  return layout;
}

// The layout to use on a width x height area: the saved one where it is valid, the default elsewhere.
export function resolveLayout(saved, width, height) {
  const defaults = defaultLayout(width, height);
  const layout = {};
  for (const control of CONTROLS) {
    const item = saved?.[control];
    layout[control] = item && isNumber(item.x) && isNumber(item.y)
      ? {
          x: clamp(item.x, 0, 1),
          y: clamp(item.y, 0, 1),
          size: isNumber(item.size) ? clamp(item.size, MIN_SIZE, MAX_SIZE) : 1,
        }
      : defaults[control];
  }
  return layout;
}

// The movement area is the half of the screen where the movement control is.
export const moveSide = (layout) => (layout.move.x <= 0.5 ? "left" : "right");
