// The player's avatar image (a picture or an animated GIF) lives in IndexedDB, not in the settings:
// localStorage only holds about 5 MB, and a big picture saved there as base64 made every later
// settings save fail. The settings keep a short reference ("avatar:<sha256>") instead.
//
// Older versions saved the picture itself as a data: URL; those still work (they are a URL too)
// and migrateAvatarSetting() moves them here.

const DB_NAME = "hbclient-avatars";
const STORE = "files";
const PREFIX = "avatar:";

export const MAX_AVATAR_BYTES = 10 * 1024 * 1024;
export const AVATAR_TYPES = ["image/gif", "image/png", "image/jpeg", "image/webp"];

let dbPromise = null;
function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

async function run(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// The image type, from the first bytes (file names and MIME types can lie).
export function sniffImageType(bytes) {
  const b = bytes;
  if (!b || b.length < 12) return "";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return "image/webp";
  return "";
}

async function sha256hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, "0")).join("");
}

export const isAvatarRef = (value) => typeof value === "string" && value.startsWith(PREFIX);

// Saves a picked file (File/Blob) and returns its reference. Throws an Error with a user-facing
// `code` ("tooBig" or "notImage") when the file cannot be used.
export async function saveAvatar(file) {
  if (file.size > MAX_AVATAR_BYTES) throw Object.assign(new Error("Avatar file too big"), { code: "tooBig" });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImageType(bytes);
  if (!type) throw Object.assign(new Error("Not an image"), { code: "notImage" });
  const hash = await sha256hex(bytes);
  // Only one avatar is kept: the previous one is replaced.
  await run("readwrite", (store) => {
    store.clear();
    return store.put(new Blob([bytes], { type }), hash);
  });
  return PREFIX + hash;
}

export async function deleteAvatars() {
  try {
    await run("readwrite", (store) => store.clear());
  } catch (e) {
    console.warn("Could not clear the stored avatar", e);
  }
}

// The Blob of a reference (or of an old data: URL), or null if there is none.
export async function loadAvatarBlob(value) {
  if (!value) return null;
  if (isAvatarRef(value)) {
    try {
      return (await run("readonly", (store) => store.get(value.slice(PREFIX.length)))) ?? null;
    } catch (e) {
      console.warn("Could not read the stored avatar", e);
      return null;
    }
  }
  if (value.startsWith("data:")) {
    try {
      return await (await fetch(value)).blob();
    } catch {
      return null;
    }
  }
  return null;
}

// A URL the renderer can load, for a reference (an object URL, kept for the session) or for an
// old data: URL (returned as is). null when there is no avatar or it cannot be read.
const urls = new Map(); // reference -> object URL
export async function resolveAvatarUrl(value) {
  if (!value) return null;
  if (!isAvatarRef(value)) return value.startsWith("data:") ? value : null;
  if (urls.has(value)) return urls.get(value);
  const blob = await loadAvatarBlob(value);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urls.set(value, url);
  return url;
}

// Moves an avatar saved by older versions (a data: URL in the settings) into IndexedDB. Returns the
// new reference, or null when there was nothing to move.
export async function migrateAvatarSetting(value) {
  if (typeof value !== "string" || !value.startsWith("data:")) return null;
  const blob = await loadAvatarBlob(value);
  if (!blob || !blob.size) return null;
  return saveAvatar(blob);
}
