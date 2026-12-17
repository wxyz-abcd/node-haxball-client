# Plugins

Plugins are `.js` files in the `addons/plugins` folder (Settings → Plugins → Open folder). They are
loaded when the app starts and listed in Settings → Plugins, where they are enabled and configured.
Plugins only exist in the desktop app.

A plugin file can have two parts:

- **The room part** (`module.exports = function (API) { ... }`): a node-haxball plugin, created for
  every room you join or create. It gets the room's events (`onPlayerJoin`, `onPlayerChat`...). See
  the [node-haxball examples](https://github.com/wxyz-abcd/node-haxball/tree/main/examples/plugins).
- **The client part** (`module.exports.client = function (app) { ... }`): runs while the plugin is
  enabled, outside of any room too. It extends the client: room list, joining rooms, buttons, chat
  commands and drawing over the field.

Every plugin file needs the room part, because that is where its name, description and variables
are defined. A plugin that only extends the client leaves it empty.

> Plugins run with full access to your computer. Only add files you trust.

## The plugin catalog

Settings → Plugins → **Explore** lists the plugins published in
[jerryoldson/node-haxball-client-plugins](https://github.com/jerryoldson/node-haxball-client-plugins)
(`src/features/plugins/pluginCatalog.js`). Each plugin there is one file, `plugins/<Name>.js`, and
gets in through a reviewed pull request. On every merge a GitHub Action checks the plugins, writes
`index.json` (name, version, author, description, what the plugin uses and the SHA-256 of its file)
and publishes it with the files on GitHub Pages. The client reads that index, shows **Install** or
**Update** (when the catalog has a newer `metadata.version`), and saves a downloaded plugin only if
its hash is the one in the index. Updating a plugin saved under another file name replaces that file.

**Publish**, on an installed plugin, opens GitHub to propose it as a pull request: a new file with the
code already in it, or, when the code is too long for the link or the plugin is already in the catalog,
the page to create or edit the file with the code copied to paste.

## Example: auto join

Retries joining a room until there is a free spot.

```js
module.exports = function (API) {
  const { Plugin, VariableType } = API;
  Object.setPrototypeOf(this, Plugin.prototype);
  Plugin.call(this, "AutoJoin", false, {
    version: "1.0",
    author: "you",
    description: "Retries joining a full room until there is a free spot.",
  });
  this.defineVariable({
    name: "retryMs",
    description: "Milliseconds between attempts.",
    type: VariableType.Integer,
    value: 3000,
    range: { min: 1000, max: 60000, step: 500 },
  });
};

module.exports.client = function (app) {
  let timer = null;
  const offFailed = app.on("joinFailed", (e) => {
    if (e.reason !== "full") return;
    timer = setTimeout(e.retry, app.variables.retryMs);
  });
  const offJoined = app.on("roomJoined", () => clearTimeout(timer));
  // Runs when the plugin is disabled (or reloaded): stop what app.on/addButton/... did not start.
  return () => {
    clearTimeout(timer);
    offFailed();
    offJoined();
  };
};
```

## Variable types

Variables are defined with `this.defineVariable({ name, description, type, value, range })` and are
edited in Settings → Plugins. Every node-haxball `VariableType` has an editor:

| Type | Editor | Value |
|---|---|---|
| `Void` | "Run" button (only inside a room) | a function |
| `Boolean` | toggle | `true` / `false` |
| `Integer`, `Number` | number field (`range`: `min`, `max`, `step`) | number |
| `String` | text field (`range.max`: max length) | string |
| `Color` | color picker + "none" | integer, `-1` for none |
| `CollisionFlags` | one checkbox per flag | bit mask (`API.CollisionFlags`) |
| `Coordinate` | two number fields | `[x, y]` |
| `Team`, `TeamWithSpec` | dropdown | `1` red, `2` blue (`0` spectators) |
| `BgType` | dropdown | `0` none, `1` grass, `2` hockey |
| `CameraFollow` | dropdown | `0` none, `1` player |
| `KickOffReset` | dropdown | `true` full, `false` partial |
| `Flag` | country dropdown | country code, e.g. `"ar"` |
| `PlayerId` | players of the room (a number outside rooms) | player id |
| `PlayerPositionInGame` | dropdown | `API.PlayerPositionInGame` value |
| `Keys` | press keys to add them, × to remove | array of `KeyboardEvent.code`, e.g. `["F8", "KeyC"]` |
| `File` | file picker (not saved between sessions) | a browser `File` |
| `Progress` | read-only progress bar, set by the plugin | `0`–`100`, or `null` to hide |

Values are saved and restored, except `Void`, `File` and `Progress`.

```js
this.defineVariable({ name: "hotkey", description: "Keys that do it.", type: VariableType.Keys, value: ["F8"] });
// later: if (this.hotkey.includes(event.code)) ...
```

## The client API (`app`), version 4

This is the stable API: new versions add to it but do not change what is here. `app.version` tells
which version the client has. Everything registered through `app` is removed automatically when the
plugin stops, and an error thrown by a plugin is logged without breaking the client.

### Events: `app.on(event, handler)`

Returns a function that removes the handler.

| Event | Payload | When |
|---|---|---|
| `roomListLoaded` | `{ rooms }` | The room list was loaded or refreshed. |
| `beforeJoin` | `{ roomId }` | A join attempt starts (also on every retry). |
| `joinFailed` | `{ roomId, reason, code, message, retry }` | A join attempt failed. `reason` is `"full"`, `"password"`, `"banned"`, `"kicked"`, `"closed"` or `"other"`; `code` is node-haxball's error code; `retry()` tries again (it does nothing once the player left the join screen). |
| `roomJoined` | `{ room, isHost }` | The player entered a room: joined, created or the sandbox. |
| `roomLeft` | `{ room }` | The player left that room. |
| `languageChanged` | `{ language }` | The language changed (`"english"`, `"spanish"`, `"portuguese"`, `"turkish"`). |
| `screenChanged` | `{ screen, previous }` | The player went to another screen (see `app.screen`). *(v2)* |
| `ping` | `{ ping, median, max }` | A new ping measure in a room you joined (not as host), in ms. `ping` is negative for a lost packet. *(v2)* |
| `avatarChanged` | `{ avatar }` | The player picked another avatar picture or GIF in Settings → Misc, or cleared it (`avatar` is `null`). Read it with `app.getMyAvatar()`. *(v3)* |

Game events (a goal, the game starting or stopping, a stadium change, a pause...) come to the
room part, as `onTeamGoal`, `onGameStart`, `onStadiumChange`... See
[Room events in the client part](#room-events-in-the-client-part).

### Actions

| Action | What it does |
|---|---|
| `app.joinRoom(roomId, { password })` | Joins a room, as joining from the room list does. |
| `app.getRoomList()` | The rooms of the last `roomListLoaded` (`[]` before the list was opened). |
| `app.navigate(screen)` | Opens `"roomList"`, `"createRoom"`, `"sandbox"` or `"nickname"`. |
| `app.notice(text)` | Shows a message in the chat of the current room (nothing outside a room). |
| `app.toast(text, { duration })` | Shows a short message at the top of the screen, on any screen, for `duration` ms (2500 by default; `0` keeps it until hidden). At most 3 are shown. Returns a function that hides it. *(v2)* |
| `app.addHotkey(keys, run, { block, repeat })` | Calls `run(event)` when one of `keys` is pressed, except while typing (chat, text fields) or with Ctrl/Alt/Meta held. `keys` is the name of one of the plugin's variables (`Keys` or `String`, read on every press), a `KeyboardEvent.code` such as `"F8"`, or an array of codes. `block: true` keeps those keys from the game; `repeat: true` also runs while the key is held. Returns a function that removes it. *(v2)* |
| `app.blockKey(keys)` | Keeps `keys` (as in `addHotkey`) from reaching the game, except while typing. E.g. `app.blockKey("KeyP")` so P does not pause. Returns a function that removes it. *(v2)* |
| `app.hideHud()` | Hides the client's FPS, input lag and network HUD (the player's settings are not changed), e.g. to draw your own with `app.stats`. Returns a function that shows it again. *(v2)* |
| `app.setDiscColor(discId, color)` | Draws a disc that is not a player (`0` is the ball) with `color` on your screen only: the room and the other players do not see it. `color` is an integer such as `0xff8800` (what a `Color` variable holds), `-1` for no fill, or `null` to draw the disc's own color again. A disc keeps the color of the first plugin that gave one. It is removed when you leave the room and when the plugin stops. *(v4)* |
| `app.setDiscTexture(discId, source, { size })` | Fills a disc that is not a player (`0` is the ball) with a texture on your screen only; it is drawn instead of the disc's color. `source` is a picture or GIF (a URL: `https:`, `http:`, `data:image/`, `blob:`; a `Blob` or bytes), cropped to the disc as avatars are, or a function `paint(ctx, frame)` that draws the texture on a square canvas on every frame the disc is drawn (see [Painted textures](#painted-textures)). `size` is the side of that canvas in pixels (16–512, 128 by default). `null` removes it. A disc keeps the texture of the first plugin that gave one. It is removed when you leave the room and when the plugin stops; a `paint` that throws is removed. *(v4)* |
| `app.addButton({ place, label, title, onClick })` | Adds a button to the room list (`place: "roomList"`) or next to the in-game menu (`place: "game"`). Returns a function that removes it. |
| `app.addChatCommand(name, run, { description })` | Adds `/name` to the chat of every room. `run(args, { room })` gets the words after the command. Returns a function that removes it. The client's own commands (`/avatar`, `/extrapolation`...) cannot be replaced. |
| `app.addOverlay(draw)` | Calls `draw(frame)` after every rendered game frame, to draw on a transparent canvas over the field. Returns a function that removes it. |
| `app.getMyAvatar()` | A promise of the avatar the player picked in Settings → Misc, as a `Blob` (a picture or a GIF; its `type` is the image type), or `null` if there is none. *(v3)* |
| `app.setPlayerAvatar(playerId, source)` | Draws `source` on that player's disc in the current room, the way the player's own avatar is drawn (GIFs animate, the picture is cropped to the disc). `source` is a URL (`https:`, `http:`, `data:image/`, `blob:`), a `Blob` or bytes; `null` removes it. It is removed when that player leaves, when you leave the room and when the plugin stops. Your own disc always shows the avatar picked in Settings, and a player keeps the picture of the first plugin that gave one. *(v3)* |

### Overlay frames

`draw({ ctx, width, height, room, state, toScreen, scale, paused })`:

- `ctx`: a 2D canvas context, already cleared, in CSS pixels.
- `width`, `height`: size of the canvas in CSS pixels.
- `room`: the node-haxball room. `state`: the room state that frame was drawn from (positions
  include extrapolation), e.g. `state.gameState.physicsState.discs[0].pos` is the ball.
- `toScreen(x, y)`: map coordinates to `{ x, y }` canvas pixels, following the camera and zoom.
- `scale`: canvas pixels per map unit (a disc of radius `r` is `r * scale` pixels). *(v2)*
- `paused`: whether the game is paused. *(v2)*

```js
app.addOverlay(({ ctx, state, toScreen }) => {
  const ball = state.gameState?.physicsState.discs[0];
  if (!ball) return;
  const p = toScreen(ball.pos.x, ball.pos.y);
  ctx.strokeStyle = "yellow";
  ctx.beginPath();
  ctx.arc(p.x, p.y, 30, 0, Math.PI * 2);
  ctx.stroke();
});
```

### Painted textures

`paint(ctx, { size, dt, time, paused, disc })`:

- `ctx`: the 2D context of a `size` × `size` canvas, already cleared. The canvas is stretched over
  the disc, so its inscribed circle is what shows.
- `dt`: ms since the last time it was painted (`0` the first time). `time`: the frame's time, in ms.
- `paused`: whether the game is paused.
- `disc`: `{ x, y, radius, vx, vy }`, where the disc is drawn this frame (map units, with
  extrapolation) and its speed (map units per game tick).

It runs on every rendered frame while the disc is on the field: keep it fast (precompute what does not
change). The `ball3D` plugin of the catalog uses it to draw a ball that rolls as it moves.

```js
// A ball that spins faster the faster it goes.
let angle = 0;
app.setDiscTexture(0, (ctx, { size, dt, disc }) => {
  angle += Math.hypot(disc.vx, disc.vy) * dt * 0.01;
  ctx.translate(size / 2, size / 2);
  ctx.rotate(angle);
  ctx.fillStyle = "white";
  ctx.fillRect(-size / 2, -size / 2, size, size);
  ctx.fillStyle = "black";
  ctx.fillRect(-size / 2, -size / 8, size, size / 4);
});
```

### Values

| Property | Value |
|---|---|
| `app.variables` | The plugin's variables with the values saved in Settings → Plugins (read it when needed: it follows changes). A `File` variable holds the `File` picked in Settings, or its default if none was picked; it lasts only for the session. |
| `app.room` | The room the player is in, or `null`. |
| `app.language` | The current language. |
| `app.screen` | Where the player is: `"nickname"`, `"roomList"`, `"createRoom"`, `"joining"`, `"sandbox"`, `"replay"` or `"game"` (in a room). *(v2)* |
| `app.stats` | `{ fps, inputLag, ping, maxPing }` of the current room, as the HUD shows them (ms; `null` until measured, and outside rooms). *(v2)* |
| `app.gameCanvas` | The canvas the game is drawn on while in a room, or `null`. For plugins that place their own canvas over it: use `app.addOverlay` when a 2D canvas is enough. *(v2)* |
| `app.name` | The plugin's name. |
| `app.version` | The version of this API (`4`). Things marked *(v2)*, *(v3)* or *(v4)* need that version or a newer one. |

### Example: a hotkey and a toast

```js
// In the room part: this.defineVariable({ name: "toggleKeys", type: VariableType.Keys, value: ["F7"], description: "..." });
module.exports.client = function (app) {
  let visible = true;
  app.addHotkey("toggleKeys", () => {
    visible = !visible;
    app.toast(visible ? "Radar on" : "Radar off", { duration: 1200 });
  });
  app.addOverlay(({ ctx }) => {
    if (visible) ctx.fillRect(10, 10, 100, 60);
  });
};
```

## Room events in the client part

Both parts of a plugin are in the same file, which is loaded once, so they can share variables
declared at the top of the file. The room part receives the room's events and passes them on:

```js
let onGoal = null; // set by the client part while it runs

module.exports = function (API) {
  // ...Plugin.call(this, ...) and variables as usual
  this.onTeamGoal = (teamId) => onGoal?.(teamId);
};

module.exports.client = function (app) {
  onGoal = (teamId) => app.toast(teamId === 1 ? "Red scores!" : "Blue scores!");
  return () => { onGoal = null; };
};
```

- The room part is created again for every room (and once without a room, to read its name and
  variables), so set things up in its callbacks or `initialize`, not when it is created.
- Its callbacks only run while the plugin is enabled, the same as the client part.
- The current room is always `app.room`: no need to keep it from the room part.

Want something that is not here? Open an issue describing the plugin you want to write: new events
and actions are added when a plugin needs them.
