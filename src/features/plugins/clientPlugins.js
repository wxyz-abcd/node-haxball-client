// Client plugins: the optional client part of a plugin file, which extends the client itself
// (room list, joining, buttons, chat commands, drawing over the field) instead of a single room.
//
//   module.exports = function (API) { ... };      // the room plugin, as always
//   module.exports.client = function (app) {      // runs while the plugin is enabled
//     const off = app.on("joinFailed", (e) => { if (e.reason === "full") setTimeout(e.retry, 3000); });
//     return off;                                  // optional: called when the plugin stops
//   };
//
// `app` is the stable API (see public/addons/README.md). Everything a plugin registers through it is
// removed when the plugin stops, and an error thrown by a plugin never breaks the client.

import { normalizeKeys } from "./keyNames.js";

export const CLIENT_API_VERSION = 4;

export const EVENTS = [
  "roomListLoaded", "beforeJoin", "joinFailed", "roomJoined", "roomLeft", "languageChanged",
  "screenChanged", "ping", "avatarChanged",
];
export const SCREENS = { roomList: "/RoomList", createRoom: "/CreateRoom", sandbox: "/CreateSandbox", nickname: "/" };
export const BUTTON_PLACES = ["roomList", "game"];

// Route of each screen the player can be on (app.screen); "game" while in a room.
const ROUTE_SCREENS = [
  ["/RoomList", "roomList"],
  ["/CreateRoom", "createRoom"],
  ["/JoinRoom/", "joining"],
  ["/CreateSandbox", "sandbox"],
  ["/Replay", "replay"],
  ["/", "nickname"],
];
const TOAST_LIMIT = 3;
const TOAST_MAX_LENGTH = 300;

const handlers = new Map(EVENTS.map((event) => [event, new Set()]));
const buttons = new Set();
const commands = new Map(); // name -> { name, description, run, plugin }
const overlays = new Set();
const hotkeys = new Set(); // { plugin, codes(), run, block, repeat }
const hudHiders = new Set();
const running = new Map(); // plugin name -> { stop }
const uiListeners = new Set();
let buttonsSnapshot = [];
let toasts = []; // { id, plugin, text }, oldest first
let toastId = 0;

// What the client provides; set by ClientPluginsHost (navigation needs the router).
const host = {
  navigate: () => {},
  getLanguage: () => "english",
  getMyAvatar: async () => null, // Blob of the player's avatar picture or GIF, or null
};
let lastRoomList = [];
let currentRoom = null;
let gameCanvas = null;
let routeScreen = "nickname";
// Pictures plugins give to players of the current room (app.setPlayerAvatar): playerId -> entry.
// { url, plugin, objectUrl }: objectUrl is set when the plugin gave bytes and must be revoked.
const playerAvatars = new Map();
// Colors plugins give to discs of the current room, drawn only here (app.setDiscColor):
// discId -> { color, plugin }.
const discColors = new Map();
// Textures plugins give to discs of the current room (app.setDiscTexture): discId -> entry.
// { plugin, source, objectUrl }: source is what the renderer reads, { url } or { paint, size }.
const discTextures = new Map();
const PAINT_SIZE = { min: 16, max: 512, default: 128 };
let screen = "nickname";

// Measured while in a room (app.stats); null when not known yet.
const emptyStats = () => ({ fps: null, inputLag: null, ping: null, maxPing: null });
let stats = emptyStats();
const statsCounters = { frames: 0, since: null, lagSum: 0, lagCount: 0, lastInput: null };

function updateScreen() {
  const next = currentRoom ? "game" : routeScreen;
  if (next === screen) return;
  const previous = screen;
  screen = next;
  emit("screenChanged", { screen, previous });
}

// The room the player is in (set by the game screen), or null. `canvas` is the game's canvas.
export function setCurrentRoom(room, canvas = null) {
  // Player ids belong to a room: the pictures given in the previous one do not apply anymore.
  if ((room ?? null) !== currentRoom) {
    clearPlayerAvatars();
    discColors.clear();
    clearDiscTextures();
  }
  currentRoom = room ?? null;
  gameCanvas = currentRoom ? canvas : null;
  if (!currentRoom) {
    stats = emptyStats();
    Object.assign(statsCounters, { frames: 0, since: null, lagSum: 0, lagCount: 0, lastInput: null });
  }
  updateScreen();
}

// The router's path (set by ClientPluginsHost).
export function setRoute(pathname) {
  const path = String(pathname ?? "/");
  const found = ROUTE_SCREENS.find(([prefix]) => (prefix.endsWith("/") && prefix !== "/" ? path.startsWith(prefix) : path === prefix));
  routeScreen = found ? found[1] : "other";
  updateScreen();
}

export function getScreen() {
  return screen;
}

// Called by the game screen after every rendered frame: FPS, and input lag as the HUD measures it
// (average time from a key or mouse press to the next frame, over 10 presses).
export function frameRendered(now, lastInputTime) {
  const c = statsCounters;
  if (c.since === null) c.since = now; // frames are counted after this one
  else c.frames++;
  if (now - c.since >= 1000) {
    stats.fps = Math.round((c.frames * 1000) / (now - c.since));
    c.frames = 0;
    c.since = now;
  }
  if (lastInputTime && lastInputTime !== c.lastInput) {
    c.lastInput = lastInputTime;
    c.lagSum += now - lastInputTime;
    c.lagCount++;
    if (c.lagCount >= 10) {
      stats.inputLag = c.lagSum / c.lagCount;
      c.lagSum = 0;
      c.lagCount = 0;
    }
  }
}

// Called by the renderer on every ping measure. `ping` is negative for a lost packet.
export function pingChanged(ping, median, max) {
  stats.ping = median;
  stats.maxPing = max;
  emit("ping", { ping, median, max });
}

// ── Player avatars given by plugins ─────────────────────────────────────────────

function releaseAvatar(entry) {
  if (entry?.objectUrl) URL.revokeObjectURL(entry.objectUrl);
}

function clearPlayerAvatars(plugin = null) {
  for (const [id, entry] of [...playerAvatars]) {
    if (plugin !== null && entry.plugin !== plugin) continue;
    playerAvatars.delete(id);
    releaseAvatar(entry);
  }
}

// Called by the game screen when a player leaves the current room.
export function playerLeftRoom(playerId) {
  const entry = playerAvatars.get(playerId);
  if (!entry) return;
  playerAvatars.delete(playerId);
  releaseAvatar(entry);
}

// The picture a plugin gave to a player of the current room (a URL the renderer loads), or null.
export function getPlayerAvatarUrl(playerId) {
  return playerAvatars.get(playerId)?.url ?? null;
}

// ── Disc colors given by plugins ───────────────────────────────────────────────

function clearDiscColors(plugin) {
  for (const [id, entry] of [...discColors]) if (entry.plugin === plugin) discColors.delete(id);
}

function clearDiscTextures(plugin = null) {
  for (const [id, entry] of [...discTextures]) {
    if (plugin !== null && entry.plugin !== plugin) continue;
    discTextures.delete(id);
    releaseAvatar(entry);
  }
}

// What a plugin gave to a disc of the current room to draw: { url }, { paint, size } or null.
export function getDiscTexture(discId) {
  return discTextures.get(discId)?.source ?? null;
}

// The color a plugin gave to a disc of the current room (an integer, -1 for none), or null.
export function getDiscColor(discId) {
  return discColors.get(discId)?.color ?? null;
}

export function isHudHidden() {
  return hudHiders.size > 0;
}

// ── Hotkeys ────────────────────────────────────────────────────────────────────

const isTyping = (target) =>
  !!target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || !!target.isContentEditable);

// keydown/keyup on the document, capture phase: before the game (it listens on window, bubbling),
// and after the settings' key pickers (window, capture), which stop the keys they take.
export function handleKeyEvent(e) {
  if (!hotkeys.size || isTyping(e.target)) return;
  for (const hotkey of [...hotkeys]) {
    let codes;
    try {
      codes = hotkey.codes();
    } catch (error) {
      report(hotkey.plugin, "hotkey keys failed", error);
      continue;
    }
    if (!codes.includes(e.code)) continue;
    if (hotkey.block) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (e.type !== "keydown" || !hotkey.run) continue;
    if ((e.repeat && !hotkey.repeat) || e.ctrlKey || e.altKey || e.metaKey) continue;
    try {
      hotkey.run(e);
    } catch (error) {
      report(hotkey.plugin, `hotkey ${e.code} failed`, error);
    }
  }
}

let keyListening = false;
function listenToKeys() {
  if (keyListening || typeof document === "undefined") return;
  keyListening = true;
  document.addEventListener("keydown", handleKeyEvent, true);
  document.addEventListener("keyup", handleKeyEvent, true);
}

export function setHost(partial) {
  Object.assign(host, partial);
}

function report(plugin, what, error) {
  console.error(`[plugin ${plugin}] ${what}`, error);
}

function notifyUI() {
  uiListeners.forEach((listener) => listener());
}

function changedUI() {
  buttonsSnapshot = [...buttons];
  notifyUI();
}

export function getToastsSnapshot() {
  return toasts;
}

// ── Used by the client ─────────────────────────────────────────────────────────

// Calls every handler of `event`; handlers run one by one and a failing one does not stop the rest.
export function emit(event, payload = {}) {
  if (event === "roomListLoaded") lastRoomList = payload.rooms ?? [];
  for (const { plugin, fn } of handlers.get(event) ?? []) {
    try {
      fn(payload);
    } catch (error) {
      report(plugin, `"${event}" handler failed`, error);
    }
  }
}

// Runs a plugin chat command. Returns false when no plugin registered `name`.
export function runChatCommand(name, args, context) {
  const command = commands.get(String(name).toLowerCase());
  if (!command) return false;
  try {
    command.run(args, context);
  } catch (error) {
    report(command.plugin, `command /${name} failed`, error);
  }
  return true;
}

export function getChatCommands() {
  return [...commands.values()].map(({ name, description }) => ({ name, description }));
}

export function hasOverlays() {
  return overlays.size > 0;
}

// Draws every overlay; `frame` is { ctx, width, height, room, state, toScreen }.
export function drawOverlays(frame) {
  for (const overlay of overlays) {
    frame.ctx.save();
    try {
      overlay.draw(frame);
    } catch (error) {
      report(overlay.plugin, "overlay failed, removing it", error);
      overlays.delete(overlay);
    }
    frame.ctx.restore();
  }
}

export function getButtons(place) {
  return buttonsSnapshot.filter((button) => button.place === place);
}

export function subscribeUI(listener) {
  uiListeners.add(listener);
  return () => uiListeners.delete(listener);
}

export function getButtonsSnapshot() {
  return buttonsSnapshot;
}

export function isRunning(name) {
  return running.has(name);
}

// ── The API a plugin gets ──────────────────────────────────────────────────────

function createApp(name, getVariables) {
  const cleanups = new Set();
  const track = (remove) => {
    let removed = false;
    const once = () => {
      if (removed) return;
      removed = true;
      cleanups.delete(once);
      remove();
    };
    cleanups.add(once);
    return once;
  };

  const app = {
    version: CLIENT_API_VERSION,
    name,

    on(event, fn) {
      if (!handlers.has(event)) throw new Error(`Unknown event "${event}". Events: ${EVENTS.join(", ")}`);
      if (typeof fn !== "function") throw new Error("on(event, fn): fn must be a function");
      const entry = { plugin: name, fn };
      handlers.get(event).add(entry);
      return track(() => handlers.get(event).delete(entry));
    },

    // The plugin's variables (Settings → Plugins), with the values the user saved.
    get variables() {
      return getVariables();
    },
    get room() {
      return currentRoom;
    },
    get language() {
      return host.getLanguage();
    },
    // "nickname", "roomList", "createRoom", "joining", "sandbox", "replay" or "game" (in a room).
    get screen() {
      return screen;
    },
    // { fps, inputLag, ping, maxPing } of the current room; each is null until it is measured.
    get stats() {
      return { ...stats };
    },
    // The canvas the game is drawn on, while in a room (for plugins that place their own canvas).
    get gameCanvas() {
      return gameCanvas;
    },

    getRoomList() {
      return lastRoomList;
    },

    joinRoom(roomId, { password = null } = {}) {
      if (!roomId) throw new Error("joinRoom(roomId): roomId is required");
      host.navigate(`/JoinRoom/${roomId}`, { state: { password } });
    },

    navigate(screen) {
      const path = SCREENS[screen];
      if (!path) throw new Error(`Unknown screen "${screen}". Screens: ${Object.keys(SCREENS).join(", ")}`);
      host.navigate(path);
    },

    // A message in the chat of the current room (nothing happens outside a room).
    notice(text) {
      globalThis.dispatchEvent?.(new CustomEvent("hbclient:notice", { detail: { text: String(text) } }));
    },

    // A short message at the top of the screen, on any screen. Returns a function that hides it.
    toast(text, { duration = 2500 } = {}) {
      const toast = { id: ++toastId, plugin: name, text: String(text ?? "").slice(0, TOAST_MAX_LENGTH) };
      toasts = [...toasts, toast].slice(-TOAST_LIMIT);
      notifyUI();
      let timer = null;
      const hide = track(() => {
        clearTimeout(timer);
        if (!toasts.includes(toast)) return;
        toasts = toasts.filter((t) => t !== toast);
        notifyUI();
      });
      const ms = Number(duration);
      if (Number.isFinite(ms) && ms > 0) timer = setTimeout(hide, ms);
      return hide;
    },

    // run(event) when one of `keys` is pressed, except while typing (chat, text fields) or with
    // Ctrl/Alt/Meta held. `keys`: the name of one of the plugin's variables (a Keys or String
    // variable, read on every press), a KeyboardEvent.code such as "F8", or an array of codes.
    // { block: true } also keeps those keys from the game; { repeat: true } runs on auto-repeat too.
    addHotkey(keys, run, { block = false, repeat = false } = {}) {
      if (run != null && typeof run !== "function") throw new Error("addHotkey: run must be a function");
      let codes;
      if (Array.isArray(keys)) {
        const list = normalizeKeys(keys);
        codes = () => list;
      } else if (typeof keys === "string" && keys) {
        codes = () => {
          const variables = getVariables();
          return keys in variables ? normalizeKeys(variables[keys]) : [keys];
        };
      } else {
        throw new Error("addHotkey: keys must be a variable name, a key code or an array of key codes");
      }
      const hotkey = { plugin: name, codes, run: run ?? null, block: !!block, repeat: !!repeat };
      hotkeys.add(hotkey);
      listenToKeys();
      return track(() => hotkeys.delete(hotkey));
    },

    // Keeps `keys` (as in addHotkey) from reaching the game, except while typing.
    blockKey(keys) {
      return app.addHotkey(keys, null, { block: true });
    },

    // Hides the client's FPS, input lag and network HUD while the plugin wants it hidden (the
    // player's settings are not changed). Returns a function that shows it again.
    hideHud() {
      const token = {};
      hudHiders.add(token);
      return track(() => hudHiders.delete(token));
    },

    addButton({ place, label, title = "", onClick }) {
      if (!BUTTON_PLACES.includes(place)) throw new Error(`addButton: place must be one of ${BUTTON_PLACES.join(", ")}`);
      if (typeof onClick !== "function") throw new Error("addButton: onClick must be a function");
      const button = {
        id: `${name}:${Math.random().toString(36).slice(2)}`,
        plugin: name,
        place,
        label: String(label ?? name),
        title: String(title),
        onClick: () => {
          try {
            onClick();
          } catch (error) {
            report(name, `button "${label}" failed`, error);
          }
        },
      };
      buttons.add(button);
      changedUI();
      return track(() => {
        buttons.delete(button);
        changedUI();
      });
    },

    // /name args... in the chat of any room. run(args, { room }) gets the words after the command.
    addChatCommand(commandName, run, { description = "" } = {}) {
      const key = String(commandName ?? "").replace(/^\//, "").toLowerCase();
      if (!/^[a-z0-9_-]+$/.test(key)) throw new Error("addChatCommand: use letters, digits, _ or - for the name");
      if (typeof run !== "function") throw new Error("addChatCommand: run must be a function");
      if (commands.has(key)) throw new Error(`The command /${key} is already registered by ${commands.get(key).plugin}`);
      const command = { name: key, description: String(description), run, plugin: name };
      commands.set(key, command);
      return track(() => {
        if (commands.get(key) === command) commands.delete(key);
      });
    },

    // Blob of the avatar the player picked in Settings → Misc (a picture or a GIF), or null.
    getMyAvatar() {
      return Promise.resolve(host.getMyAvatar()).catch(() => null);
    },

    // Draws `source` on a player's disc in the current room, as the player's own avatar is drawn
    // (GIFs animate). source: a URL (https:, data:, blob:), a Blob or bytes; null removes it.
    // It is removed when the player leaves the room, when you leave the room or when the plugin
    // stops. The player's own disc always shows the avatar picked in Settings.
    setPlayerAvatar(playerId, source) {
      const id = Number(playerId);
      if (!Number.isInteger(id)) throw new Error("setPlayerAvatar: playerId must be a player id");
      const old = playerAvatars.get(id);
      if (old && old.plugin !== name) throw new Error(`setPlayerAvatar: player ${id} already has a picture from ${old.plugin}`);
      if (source == null) {
        playerAvatars.delete(id);
        releaseAvatar(old);
        return;
      }
      let entry;
      if (typeof source === "string") {
        if (!/^(https?:|data:image\/|blob:)/i.test(source)) throw new Error("setPlayerAvatar: the URL must be https:, http:, data:image/ or blob:");
        entry = { url: source, plugin: name, objectUrl: null };
      } else if (source instanceof Blob || source instanceof Uint8Array || source instanceof ArrayBuffer) {
        const objectUrl = URL.createObjectURL(source instanceof Blob ? source : new Blob([source]));
        entry = { url: objectUrl, plugin: name, objectUrl };
      } else {
        throw new Error("setPlayerAvatar: source must be a URL, a Blob, bytes or null");
      }
      if (old?.url === entry.url) {
        releaseAvatar(entry);
        return;
      }
      playerAvatars.set(id, entry);
      releaseAvatar(old);
    },

    // Draws a disc that is not a player (0 is the ball) with `color` on this screen only: the room
    // and the other players do not change. color: an integer such as 0xff8800, -1 for no fill, or
    // null to draw its own color again. It is removed when you leave the room or the plugin stops.
    setDiscColor(discId, color) {
      const id = Number(discId);
      if (!Number.isInteger(id) || id < 0) throw new Error("setDiscColor: discId must be a disc index (0 is the ball)");
      const old = discColors.get(id);
      if (old && old.plugin !== name) throw new Error(`setDiscColor: disc ${id} already has a color from ${old.plugin}`);
      if (color == null) {
        discColors.delete(id);
        return;
      }
      const value = Number(color);
      if (!Number.isInteger(value) || value < -1 || value > 0xffffff) throw new Error("setDiscColor: color must be an integer from 0 to 0xffffff, -1 or null");
      discColors.set(id, { color: value, plugin: name });
    },

    // Fills a disc that is not a player (0 is the ball) with a texture, on this screen only.
    // source: a picture or GIF (a URL, a Blob or bytes, cropped to the disc as avatars are), or a
    // function paint(ctx, frame) that draws the texture on a square canvas on every frame the disc
    // is drawn; frame is { size, dt, time, paused, disc: { x, y, radius, vx, vy } }.
    // { size } is the side of that canvas in pixels (16-512, 128 by default). null removes it.
    // It is removed when you leave the room or the plugin stops; a paint that throws is removed.
    setDiscTexture(discId, source, { size = PAINT_SIZE.default } = {}) {
      const id = Number(discId);
      if (!Number.isInteger(id) || id < 0) throw new Error("setDiscTexture: discId must be a disc index (0 is the ball)");
      const old = discTextures.get(id);
      if (old && old.plugin !== name) throw new Error(`setDiscTexture: disc ${id} already has a texture from ${old.plugin}`);
      if (source == null) {
        discTextures.delete(id);
        releaseAvatar(old);
        return;
      }
      let entry;
      if (typeof source === "function") {
        const side = Math.round(Number(size));
        if (!(side >= PAINT_SIZE.min && side <= PAINT_SIZE.max)) throw new Error(`setDiscTexture: size must be from ${PAINT_SIZE.min} to ${PAINT_SIZE.max}`);
        entry = { plugin: name, objectUrl: null, source: null };
        const paint = (ctx, frame) => {
          try {
            source(ctx, frame);
          } catch (error) {
            report(name, `disc ${id} texture failed, removing it`, error);
            if (discTextures.get(id) === entry) discTextures.delete(id);
          }
        };
        entry.source = { paint, size: side };
      } else if (typeof source === "string") {
        if (!/^(https?:|data:image\/|blob:)/i.test(source)) throw new Error("setDiscTexture: the URL must be https:, http:, data:image/ or blob:");
        entry = { plugin: name, objectUrl: null, source: { url: source } };
      } else if (source instanceof Blob || source instanceof Uint8Array || source instanceof ArrayBuffer) {
        const objectUrl = URL.createObjectURL(source instanceof Blob ? source : new Blob([source]));
        entry = { plugin: name, objectUrl, source: { url: objectUrl } };
      } else {
        throw new Error("setDiscTexture: source must be a URL, a Blob, bytes, a paint function or null");
      }
      discTextures.set(id, entry);
      releaseAvatar(old);
    },

    // draw({ ctx, width, height, room, state, toScreen }) runs on every rendered game frame, on a
    // transparent canvas over the field. toScreen(x, y) turns map coordinates into canvas pixels.
    addOverlay(draw) {
      if (typeof draw !== "function") throw new Error("addOverlay: draw must be a function");
      const overlay = { plugin: name, draw };
      overlays.add(overlay);
      return track(() => overlays.delete(overlay));
    },
  };

  const dispose = () => {
    [...cleanups].forEach((remove) => remove());
    clearPlayerAvatars(name);
    clearDiscColors(name);
    clearDiscTextures(name);
  };
  return { app, dispose };
}

// Starts a plugin's client part. Returns false (and logs) if it throws while starting.
export function startClientPlugin(name, clientFn, getVariables = () => ({})) {
  stopClientPlugin(name);
  const { app, dispose } = createApp(name, getVariables);
  let cleanup = null;
  try {
    cleanup = clientFn(app);
  } catch (error) {
    report(name, "client part failed to start", error);
    dispose();
    return false;
  }
  running.set(name, {
    clientFn,
    stop: () => {
      try {
        if (typeof cleanup === "function") cleanup();
      } catch (error) {
        report(name, "client part failed to stop", error);
      }
      dispose();
    },
  });
  return true;
}

export function stopClientPlugin(name) {
  const plugin = running.get(name);
  if (!plugin) return;
  running.delete(name);
  plugin.stop();
}

// Makes the running client parts match the enabled plugins of the registry.
export function syncClientPlugins(entries, isEnabled, getVariables) {
  const wanted = new Map(entries.filter((e) => e.client && !e.error && isEnabled(e)).map((e) => [e.name, e]));
  for (const name of [...running.keys()]) {
    if (!wanted.has(name)) stopClientPlugin(name);
  }
  for (const [name, entry] of wanted) {
    // A reloaded file brings a new client function: restart it so the new code runs.
    if (running.get(name)?.clientFn !== entry.client) startClientPlugin(name, entry.client, () => getVariables(entry));
  }
}
