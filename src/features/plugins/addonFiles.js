// Where the addon files live, for addonStore.js. Each backend lists, reads, writes and deletes
// "<folder>/<file>.js" (folder: "plugins" or "libraries") and remembers which bundled addons
// were already offered.
// - Desktop (NW.js): the addons folder in the app's data folder, which the user can open and edit.
// - Elsewhere (Android): kept by the app in localStorage; the user adds files with a file picker.

const nodeRequire = () => window.require ?? window.nw?.require;

export function folderBackend() {
  const fs = nodeRequire()("fs");
  const path = nodeRequire()("path");
  const dir = path.join(window.nw.App.dataPath, "addons");
  const fullPath = (folder, file) => path.join(dir, folder, file);
  return {
    dir,
    canOpenFolder: true,
    pathOf: fullPath,
    list(folder) {
      const full = path.join(dir, folder);
      if (!fs.existsSync(full)) return [];
      return fs.readdirSync(full).filter((f) => f.toLowerCase().endsWith(".js"));
    },
    read: (folder, file) => fs.readFileSync(fullPath(folder, file), "utf8"),
    exists: (folder, file) => fs.existsSync(fullPath(folder, file)),
    write(folder, file, code) {
      fs.mkdirSync(path.join(dir, folder), { recursive: true });
      fs.writeFileSync(fullPath(folder, file), code, "utf8");
    },
    remove: (folder, file) => fs.rmSync(fullPath(folder, file), { force: true }),
    readOffered() {
      try {
        return JSON.parse(fs.readFileSync(path.join(dir, ".bundled.json"), "utf8"));
      } catch {
        return []; // first run, or a folder from before this file existed
      }
    },
    writeOffered(list) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, ".bundled.json"), JSON.stringify(list, null, 2), "utf8");
    },
    openFolder() {
      fs.mkdirSync(dir, { recursive: true });
      window.nw.Shell.openItem(dir);
    },
    require: nodeRequire(),
  };
}

const FILES_KEY = "addonFiles";
const OFFERED_KEY = "addonFiles.offered";

// storage: localStorage, or anything with getItem/setItem (tests).
export function storageBackend(storage = window.localStorage) {
  const readAll = () => {
    try {
      return JSON.parse(storage.getItem(FILES_KEY)) ?? {};
    } catch {
      return {};
    }
  };
  const writeAll = (files) => storage.setItem(FILES_KEY, JSON.stringify(files));
  const key = (folder, file) => `${folder}/${file}`;
  return {
    dir: null,
    canOpenFolder: false,
    pathOf: key,
    list: (folder) => Object.keys(readAll()).filter((k) => k.startsWith(`${folder}/`)).map((k) => k.slice(folder.length + 1)),
    read(folder, file) {
      const code = readAll()[key(folder, file)];
      if (code == null) throw new Error(`${key(folder, file)} not found`);
      return code;
    },
    exists: (folder, file) => key(folder, file) in readAll(),
    write(folder, file, code) {
      writeAll({ ...readAll(), [key(folder, file)]: code });
    },
    remove(folder, file) {
      const files = readAll();
      delete files[key(folder, file)];
      writeAll(files);
    },
    readOffered() {
      try {
        return JSON.parse(storage.getItem(OFFERED_KEY)) ?? [];
      } catch {
        return [];
      }
    },
    writeOffered: (list) => storage.setItem(OFFERED_KEY, JSON.stringify(list)),
    openFolder() {},
    // No Node here: addons that need it (fs, path...) get an error they can catch.
    require(name) {
      throw new Error(`require("${name}") is not available on this platform`);
    },
  };
}

export const createBackend = () => (window.nw ? folderBackend() : storageBackend());
