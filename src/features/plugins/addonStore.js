// Loads the user's addons (plugins and libraries) from addonFiles.js: the addons folder on desktop
// (<nw dataPath>/addons/{plugins,libraries}/*.js), app storage on Android.
// The bundled addons (public/addons) are copied there the first time each one is seen.
import { describeAddon, evaluateAddon, instantiateForRoom, patchAddonPrototypes } from "./addons.js";
import { createBackend } from "./addonFiles.js";

const KINDS = { plugin: "plugins", library: "libraries" };

let registry = null;
let loading = null;
let backend = null;
const listeners = new Set();

const nodeRequire = () => window.require ?? window.nw?.require;
const getBackend = () => (backend ??= createBackend());

export function getAddonsDir() {
  return getBackend().dir;
}

// Bundled files live next to index.html (vite copies public/ into dist/). The page may be
// served over http (dev), chrome-extension:// (packaged nw), https://localhost (Android) or
// file://, where fetch fails.
async function readBundled(relativePath) {
  const url = new URL(`./addons/${relativePath}`, window.location.href);
  if (url.protocol === "file:") {
    const fs = nodeRequire()("fs");
    return fs.readFileSync(nodeRequire()("url").fileURLToPath(url.href), "utf8");
  }
  const res = await fetch(url.href);
  if (!res.ok) throw new Error(`${res.status} ${url.href}`);
  return res.text();
}

// Copies bundled addons the user hasn't been offered yet. Each one is offered once: deleting it
// keeps it deleted, and a file the user already has (or edited) is never overwritten.
// If the manifest can't be read nothing is created, so it is retried next time.
async function syncBundledAddons(files) {
  let manifest;
  try {
    manifest = JSON.parse(await readBundled("manifest.json"));
  } catch (e) {
    console.warn("Bundled addons manifest not found", e);
    return;
  }
  const offeredSet = new Set(files.readOffered());
  let changed = false;
  for (const folder of Object.values(KINDS)) {
    for (const file of manifest[folder] ?? []) {
      const key = `${folder}/${file}`;
      if (offeredSet.has(key)) continue;
      try {
        if (!files.exists(folder, file)) files.write(folder, file, await readBundled(key));
        offeredSet.add(key);
        changed = true;
      } catch (e) {
        console.warn(`Could not copy bundled addon ${key}`, e);
      }
    }
  }
  if (changed) files.writeOffered([...offeredSet]);
}

function scanFolder(API, files, kind) {
  const folder = KINDS[kind];
  const entries = [];
  const seen = new Set();
  const names = files.list(folder).sort((a, b) => a.localeCompare(b));
  for (const file of names) {
    const entry = { kind, file, path: files.pathOf(folder, file), name: file.replace(/\.js$/i, "") };
    try {
      const code = files.read(folder, file);
      entry.Factory = evaluateAddon(code, `${folder}/${file}`, files.require);
      Object.assign(entry, describeAddon(entry.Factory, API, kind));
      // module.exports.client = function (app) { ... }: the optional client part (clientPlugins.js).
      entry.client = kind === "plugin" && typeof entry.Factory.client === "function" ? entry.Factory.client : null;
      if (seen.has(entry.name)) throw new Error(`Another ${kind} is already named "${entry.name}"`);
      seen.add(entry.name);
    } catch (error) {
      entry.error = error?.message ?? String(error);
      entry.Factory = null;
      console.error(`Failed to load ${kind} ${file}`, error);
    }
    entries.push(entry);
  }
  return entries;
}

async function load() {
  const API = window.API;
  patchAddonPrototypes(API);
  const files = getBackend();
  await syncBundledAddons(files);
  registry = {
    dir: files.dir,
    plugins: scanFolder(API, files, "plugin"),
    libraries: scanFolder(API, files, "library"),
  };
  listeners.forEach((listener) => listener(registry));
  return registry;
}

// Returns the cached registry, scanning the folder the first time (or when reload is true).
export function loadAddons({ reload = false } = {}) {
  if (!window.API) return Promise.resolve({ dir: null, plugins: [], libraries: [] });
  if (registry && !reload) return Promise.resolve(registry);
  if (!loading) {
    loading = load().finally(() => {
      loading = null;
    });
  }
  return loading;
}

export function getCachedAddons() {
  return registry;
}

export function subscribeAddons(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Instances to pass to Room.create / Room.join. mode is "create" (also the sandbox) or "join".
// A broken addon folder never blocks entering a room: it just means no addons.
export async function getRoomAddons(mode, addonsState) {
  try {
    const reg = await loadAddons();
    const { plugins, libraries, failed } = instantiateForRoom(reg, window.API, mode, addonsState);
    failed.forEach(({ name, error }) => console.error(`Addon ${name} could not be created`, error));
    return { plugins, libraries };
  } catch (e) {
    console.error("Could not load addons", e);
    return { plugins: [], libraries: [] };
  }
}

export function openAddonsFolder() {
  getBackend().openFolder();
}

// Whether the addons are files in a folder the user can open (desktop); elsewhere they are
// added with addAddonFile and removed with removeAddon.
export const canOpenAddonsFolder = () => getBackend().canOpenFolder;

// Adds (or replaces) an addon from a file the user picked, as a plugin or a library depending
// on what it creates, then reloads. Throws if the code is not an addon.
export async function addAddonFile(fileName, code) {
  const API = window.API;
  patchAddonPrototypes(API);
  const files = getBackend();
  const Factory = evaluateAddon(code, fileName, files.require);
  const kind = new Factory(API) instanceof API.Library ? "library" : "plugin";
  describeAddon(Factory, API, kind); // throws for anything that is not a usable addon
  const file = /\.js$/i.test(fileName) ? fileName : `${fileName}.js`;
  files.write(KINDS[kind], file, code);
  return loadAddons({ reload: true });
}

// The source of an installed addon (to publish it).
export function readAddonCode(entry) {
  return getBackend().read(KINDS[entry.kind], entry.file);
}

// Installs a plugin from the catalog as fileName. If the same plugin is installed under another
// file, that file is removed once the new one was added (so a failure keeps the old one).
export async function installAddon(fileName, code, previous = null) {
  let reg = await addAddonFile(fileName, code);
  if (previous && previous.file !== fileName) {
    getBackend().remove(KINDS[previous.kind], previous.file);
    reg = await loadAddons({ reload: true });
  }
  return reg;
}

export async function removeAddon(entry) {
  getBackend().remove(KINDS[entry.kind], entry.file);
  return loadAddons({ reload: true });
}
