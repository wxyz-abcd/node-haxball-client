// Clips: always keeps the last N seconds of the room and saves them as a replay (.hbr2) on demand.
//
// How it works: the built-in replay recorder runs all the time, split into segments of N seconds.
// Each segment is a full replay (a room state at its start + the events after it), so there is
// always one complete segment and one in progress: together at least N seconds of history.
// A clip merges the kept segments and trims the result to its last N seconds with Replay.trim.
//
// node-haxball has a single recorder per room, so while this plugin is active it also serves the
// room's startRecording/stopRecording/isRecording (the Rec button) from the same segments.
module.exports = function(API){
  const { AllowFlags, Plugin, VariableType, Replay } = API;

  Object.setPrototypeOf(this, Plugin.prototype);
  Plugin.call(this, "clips", true, {
    version: "0.1",
    author: "node-haxball-client",
    description: `Keeps the last seconds of the game and saves them as a replay clip.
Press a hotkey (F8 by default) or use "saveClip" to save one. Clips are saved in the clips folder (Documents/Haxball Clips by default).
The Rec button keeps working while this plugin is active.`,
    allowFlags: AllowFlags.CreateRoom | AllowFlags.JoinRoom
  });

  this.defineVariable({
    name: "clipSeconds",
    description: "Length of each clip, in seconds.",
    type: VariableType.Integer,
    value: 15,
    range: { min: 5, max: 120, step: 5 }
  });
  this.defineVariable({
    name: "hotkey",
    description: "Keys that save a clip. Leave it empty to disable.",
    type: VariableType.Keys,
    value: ["F8"]
  });
  this.defineVariable({
    name: "autoClipGoals",
    description: "Save a clip automatically after every goal.",
    type: VariableType.Boolean,
    value: false
  });
  this.defineVariable({
    name: "goalDelaySeconds",
    description: "How long after a goal the automatic clip is saved, to include the celebration.",
    type: VariableType.Integer,
    value: 2,
    range: { min: 0, max: 10, step: 1 }
  });
  this.defineVariable({
    name: "folder",
    description: "Folder for clips. Empty: Documents/Haxball Clips.",
    type: VariableType.String,
    value: "",
    range: { max: 300 }
  });
  this.defineVariable({
    name: "saveClip",
    description: "Save the last seconds now.",
    type: VariableType.Void,
    value: () => that.saveClip()
  });
  this.defineVariable({
    name: "openFolder",
    description: "Open the clips folder.",
    type: VariableType.Void,
    value: () => openFolder()
  });

  var that = this;
  const FPS = 60;
  const RECORDING_METHODS = ["startRecording", "stopRecording", "isRecording"];

  var recorder = null;   // the room's own recorder functions, while we own them
  var segments = [];     // completed segments: { bytes, startFrame, endFrame }
  var current = null;    // segment being recorded: { startFrame }
  var manualFrom = null; // frame where the Rec button started a recording
  var pendingGoalFrame = null;
  var keyListener = null;

  const now = () => that.room.currentFrameNo;
  const clipFrames = () => Math.max(1, that.clipSeconds | 0) * FPS;

  // ---- Segment buffer ----

  function startBuffer(){
    if (recorder) return;
    var room = that.room;
    recorder = {
      start: room.startRecording,
      stop: room.stopRecording,
      isRecording: room.isRecording,
      // own property descriptors to restore later (undefined: it came from the prototype)
      saved: Object.fromEntries(RECORDING_METHODS.map((k) => [k, Object.getOwnPropertyDescriptor(room, k)])),
    };
    segments = [];
    manualFrom = null;
    // Someone (the Rec button) was already recording: keep it as the start of a manual recording.
    if (recorder.isRecording.call(room)){
      var bytes = recorder.stop.call(room);
      if (bytes){
        var frames = Replay.readAll(bytes).totalFrames;
        segments.push({ bytes, startFrame: now() - frames, endFrame: now() });
        manualFrom = now() - frames;
      }
    }
    recorder.start.call(room);
    current = { startFrame: now() };
    // defineProperty also works if the prototype's methods are not writable.
    const define = (k, value) => Object.defineProperty(room, k, { value, configurable: true, writable: true });
    define("startRecording", () => {
      if (manualFrom != null) return false;
      manualFrom = now();
      return true;
    });
    define("stopRecording", () => {
      if (manualFrom == null) return null;
      var bytes = buildReplay(manualFrom);
      manualFrom = null;
      prune();
      return bytes;
    });
    define("isRecording", () => manualFrom != null);
  }

  function stopBuffer(){
    if (!recorder) return;
    var room = that.room;
    // A manual recording in progress would be lost: save what there is.
    if (manualFrom != null){
      try {
        save(buildReplay(manualFrom), "Recording");
      } catch (e) {
        console.error("clips: could not save the recording in progress", e);
      }
    }
    RECORDING_METHODS.forEach((k) => {
      if (recorder.saved[k]) Object.defineProperty(room, k, recorder.saved[k]);
      else delete room[k];
    });
    try {
      recorder.stop.call(room);
    } catch (e) {
      // ignore
    }
    recorder = null;
    segments = [];
    current = null;
    manualFrom = null;
    pendingGoalFrame = null;
  }

  // Closes the segment in progress and starts the next one in the same tick.
  function rotate(){
    var room = that.room;
    var bytes = recorder.stop.call(room);
    recorder.start.call(room);
    var frame = now();
    if (bytes) segments.push({ bytes, startFrame: current.startFrame, endFrame: frame });
    current = { startFrame: frame };
    prune();
  }

  // Keeps only what a clip (or the manual recording) can still need.
  function prune(){
    var keepFrom = now() - clipFrames();
    if (manualFrom != null) keepFrom = Math.min(keepFrom, manualFrom);
    segments = segments.filter((s) => s.endFrame > keepFrom);
  }

  // Appends consecutive replays: each one starts exactly where the previous one ended.
  function mergeReplays(list){
    var merged = Replay.readAll(list[0]);
    for (var i = 1; i < list.length; i++){
      var next = Replay.readAll(list[i]);
      var offset = merged.totalFrames;
      next.events.forEach((e) => {
        e.frameNo += offset;
        merged.events.push(e);
      });
      next.goalMarkers.forEach((g) => merged.goalMarkers.push({ teamId: g.teamId, frameNo: g.frameNo + offset }));
      merged.totalFrames += next.totalFrames;
    }
    return merged;
  }

  // Replay of everything from `fromFrame` until now.
  function buildReplay(fromFrame){
    rotate();
    var list = segments.filter((s) => s.endFrame > fromFrame);
    if (!list.length) return null;
    var merged = mergeReplays(list.map((s) => s.bytes));
    var wanted = now() - fromFrame;
    // Measured from the end, which is now. Keep at least one frame.
    var begin = wanted > 0 ? Math.min(Math.max(0, merged.totalFrames - wanted), merged.totalFrames - 1) : 0;
    if (begin > 0) Replay.trim(merged, { beginFrameNo: begin });
    return Replay.writeAll(merged);
  }

  // Exposed for other addons and tests: the last `seconds` (default clipSeconds) as .hbr2 bytes.
  this.buildClip = function(seconds){
    if (!recorder) return null;
    var frames = seconds ? Math.round(seconds * FPS) : clipFrames();
    return buildReplay(now() - frames);
  };

  this.saveClip = function(prefix = "Clip"){
    try {
      var bytes = that.buildClip();
      if (!bytes) return notify("Nothing to clip yet.");
      save(bytes, prefix);
    } catch (e) {
      console.error("clips: could not save clip", e);
      notify("Could not save the clip: " + (e?.message ?? e));
    }
  };

  // ---- Saving ----

  const two = (n) => String(n).padStart(2, "0");
  function fileName(prefix){
    var d = new Date();
    return `${prefix}-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}h${two(d.getMinutes())}m${two(d.getSeconds())}s.hbr2`;
  }

  function nodeModules(){
    try {
      return { fs: require("fs"), path: require("path"), os: require("os") };
    } catch (e) {
      return null;
    }
  }

  function clipsFolder(){
    var m = nodeModules();
    if (!m) return null;
    return that.folder?.trim() || m.path.join(m.os.homedir(), "Documents", "Haxball Clips");
  }

  function save(bytes, prefix){
    var name = fileName(prefix);
    var m = nodeModules();
    if (m){
      var dir = clipsFolder();
      m.fs.mkdirSync(dir, { recursive: true });
      m.fs.writeFileSync(m.path.join(dir, name), Buffer.from(bytes));
      notify(`${prefix} saved: ${name}`);
      return;
    }
    if (typeof document !== "undefined"){ // no file system: download it
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      notify(`${prefix} downloaded: ${name}`);
    }
  }

  function openFolder(){
    var m = nodeModules();
    var dir = clipsFolder();
    if (!m || !dir) return;
    m.fs.mkdirSync(dir, { recursive: true });
    if (typeof nw !== "undefined") nw.Shell.openItem(dir);
  }

  // The client shows these in the chat; elsewhere they go to the console.
  function notify(text){
    if (typeof window !== "undefined" && typeof CustomEvent !== "undefined"){
      window.dispatchEvent(new CustomEvent("hbclient:notice", { detail: { text } }));
    } else {
      console.log("[clips]", text);
    }
  }

  // ---- Lifecycle ----

  // KeyboardEvent.code values; older versions of this plugin saved a single code as a string.
  function hotkeys(){
    var keys = that.hotkey;
    if (typeof keys === "string") return keys ? [keys] : [];
    return Array.isArray(keys) ? keys : [];
  }

  this.initialize = function(){
    if (that.active) startBuffer();
    if (typeof window !== "undefined"){
      keyListener = (e) => {
        if (!that.active || e.repeat || !hotkeys().includes(e.code)) return;
        var el = document.activeElement;
        if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
        e.preventDefault();
        that.saveClip();
      };
      window.addEventListener("keydown", keyListener);
    }
  };

  this.finalize = function(){
    if (keyListener) window.removeEventListener("keydown", keyListener);
    keyListener = null;
    stopBuffer();
  };

  this.onPluginActiveChange = function(plugin){
    if (plugin !== that) return;
    if (that.active) startBuffer();
    else stopBuffer();
  };

  this.onGameTick = function(){
    if (!recorder) return;
    if (now() - current.startFrame >= clipFrames()) rotate();
    if (pendingGoalFrame != null && now() >= pendingGoalFrame){
      pendingGoalFrame = null;
      that.saveClip("Goal");
    }
  };

  this.onTeamGoal = function(){
    if (recorder && that.autoClipGoals) pendingGoalFrame = now() + Math.max(0, that.goalDelaySeconds | 0) * FPS;
  };
};
