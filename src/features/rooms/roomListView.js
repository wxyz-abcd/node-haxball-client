// Search, distance filter and sorting of the room list.

// Distance filter choices in km; 0 means no limit.
export const DISTANCE_LIMITS = [0, 100, 200, 500, 1000, 2000, 5000];

export const SORT_COLUMNS = ["name", "players", "pass", "distance"];

// Direction a column sorts in when first chosen: the busiest rooms first, everything else ascending.
export const defaultDescending = (column) => column === "players";

const nameCollator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

const COMPARE = {
  name: (a, b) => nameCollator.compare(a.data.name, b.data.name),
  players: (a, b) => a.data.players - b.data.players,
  pass: (a, b) => Number(!!a.data.password) - Number(!!b.data.password), // open rooms first
  distance: (a, b) => a.dist - b.dist,
};

export function filterAndSortRooms(rooms, { search = "", maxDistance = 0, sortBy = "distance", descending = false } = {}) {
  const term = search.trim().toLowerCase();
  const compare = COMPARE[sortBy] ?? COMPARE.distance;
  const direction = descending ? -1 : 1;
  return rooms
    .filter((room) => (!term || room.data.name.toLowerCase().includes(term))
      && (!(maxDistance > 0) || room.dist <= maxDistance))
    // Rooms that tie stay ordered by distance, nearest first.
    .sort((a, b) => direction * compare(a, b) || a.dist - b.dist);
}
