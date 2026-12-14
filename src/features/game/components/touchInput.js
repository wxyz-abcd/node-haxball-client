// Key bits, as in gameInput.js.
export const UP = 1, DOWN = 2, LEFT = 4, RIGHT = 8, KICK = 16;
export const JOYSTICK_RADIUS = 60; // px the knob can travel from the center
const DEAD_ZONE = 0.25;     // fraction of the radius that counts as "not moving"
// A component counts as pressed beyond 22.5° from the other axis, which gives 8 even directions.
const AXIS_THRESHOLD = Math.sin(Math.PI / 8);

// Direction bits for a stick offset (dx, dy) in px; y grows downwards as on screen.
export function directionBits(dx, dy, radius = JOYSTICK_RADIUS) {
  const length = Math.hypot(dx, dy);
  if (length < radius * DEAD_ZONE) return 0;
  const x = dx / length, y = dy / length;
  return (y < -AXIS_THRESHOLD ? UP : 0) | (y > AXIS_THRESHOLD ? DOWN : 0)
    | (x < -AXIS_THRESHOLD ? LEFT : 0) | (x > AXIS_THRESHOLD ? RIGHT : 0);
}
