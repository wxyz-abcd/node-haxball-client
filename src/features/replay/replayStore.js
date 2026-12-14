// Hands the bytes of the picked replay file from the room list to the replay route.
// Kept in memory rather than in router state, which would copy the whole file into history.
let pending = null;

export function setPendingReplay(name, data) {
  pending = { name, data };
}

export function getPendingReplay() {
  return pending;
}

export function clearPendingReplay() {
  pending = null;
}
