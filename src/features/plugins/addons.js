// Pure helpers for node-haxball addons (plugins and libraries): evaluating their source,
// reading their metadata/variables and creating per-room instances with the saved settings.
// Nothing here touches the file system, so it can be tested in plain node.

const PATCHED = Symbol.for("node-haxball-client.addonPatch");
const VARIABLES = "__clientVariables";

// By default node-haxball throws metadata away and only keeps a variable's name and value.
// Keep both on the instance (non-enumerable) so the GUI can show descriptions, types and ranges.
export function patchAddonPrototypes(API) {
  for (const cls of [API.Plugin, API.Library]) {
    const proto = cls?.prototype;
    if (!proto || proto[PATCHED]) continue;
    const originalDefineVariable = proto.defineVariable;
    proto.defineMetadata = function (metadata) {
      Object.defineProperty(this, "metadata", { value: metadata ?? {}, configurable: true, writable: true });
    };
    proto.defineVariable = function (variable) {
      if (!Object.prototype.hasOwnProperty.call(this, VARIABLES)) {
        Object.defineProperty(this, VARIABLES, { value: [] });
      }
      const { name, type, description, range } = variable;
      const list = this[VARIABLES];
      const i = list.findIndex((v) => v.name === name);
      const def = { name, type, description, range, value: variable.value };
      if (i >= 0) list[i] = def;
      else list.push(def);
      return originalDefineVariable.call(this, variable);
    };
    Object.defineProperty(proto, PATCHED, { value: true });
  }
}

// Addon files use the CommonJS shape of node-haxball's examples: `module.exports = function(API){...}`.
export function evaluateAddon(code, filename, requireFn) {
  const module = { exports: {} };
  const fn = new Function("module", "exports", "require", "__filename", `${code}\n//# sourceURL=addon:///${filename}`);
  fn(module, module.exports, requireFn, filename);
  const Factory = module.exports?.default ?? module.exports;
  if (typeof Factory !== "function") {
    throw new Error("The file must export a function: module.exports = function(API){ ... }");
  }
  return Factory;
}

const cloneValue = (value) => (Array.isArray(value) ? [...value] : value);

// Builds a throwaway instance to read the addon's name, metadata and variable definitions.
export function describeAddon(Factory, API, kind) {
  const instance = new Factory(API);
  const expected = kind === "library" ? API.Library : API.Plugin;
  if (expected && !(instance instanceof expected)) {
    throw new Error(`This file is not a ${kind === "library" ? "Library" : "Plugin"}`);
  }
  if (!instance.name) throw new Error("The addon has no name");
  const variables = (instance[VARIABLES] ?? []).map((v) => ({ ...v, value: cloneValue(v.value) }));
  // Some addons start timers in their constructor and only stop them in finalize.
  // The probe never joins a room, so give it the chance to clean up; most finalizers
  // expect a room and throw, which is fine here.
  try {
    instance.finalize?.();
  } catch {
    // ignore
  }
  return {
    name: instance.name,
    metadata: instance.metadata ?? {},
    defaultActive: kind === "plugin" ? !!instance.active : undefined,
    variables,
  };
}

export function isAllowedIn(metadata, API, mode) {
  const flags = metadata?.allowFlags;
  if (flags == null || !API.AllowFlags) return true;
  const needed = mode === "join" ? API.AllowFlags.JoinRoom : API.AllowFlags.CreateRoom;
  return (flags & needed) !== 0;
}

// Variables that make sense to persist: functions (Void buttons) are not data, a File is a
// browser object that can't be saved, and a Progress is set by the plugin itself.
export function isPersistable(def, VariableType) {
  if (!def || def.name === "active") return false;
  if (VariableType && [VariableType.Void, VariableType.File, VariableType.Progress].includes(def.type)) return false;
  return typeof def.value !== "function";
}

// Files picked for VariableType.File variables, kept for this session only (they can't be
// saved), so the client part of the plugin sees them in app.variables too.
const sessionFiles = new Map();
const fileKey = (pluginName, varName) => `${pluginName}\u0000${varName}`;

export function setSessionFile(pluginName, varName, file) {
  sessionFiles.set(fileKey(pluginName, varName), file ?? null);
}

export function getSessionFile(pluginName, varName) {
  return sessionFiles.get(fileKey(pluginName, varName)) ?? null;
}

function sameShape(def, value) {
  if (value === undefined) return false;
  if (def.value === null || value === null) return true;
  if (Array.isArray(def.value)) return Array.isArray(value);
  return typeof def.value === typeof value;
}

export function applySavedVariables(instance, variables, saved, VariableType) {
  if (!saved) return;
  for (const def of variables) {
    if (!isPersistable(def, VariableType) || !(def.name in saved)) continue;
    const value = saved[def.name];
    if (!sameShape(def, value)) continue;
    try {
      instance[def.name] = cloneValue(value);
    } catch (e) {
      console.warn(`Could not restore ${instance.name}.${def.name}`, e);
    }
  }
}

export function createAddonInstance(entry, API, saved) {
  const instance = new entry.Factory(API);
  applySavedVariables(instance, entry.variables, saved?.vars, API.VariableType);
  for (const def of entry.variables ?? []) {
    const file = def.type === API.VariableType?.File ? getSessionFile(entry.name, def.name) : null;
    if (file) {
      try {
        instance[def.name] = file;
      } catch (e) {
        console.warn(`Could not restore ${entry.name}.${def.name}`, e);
      }
    }
  }
  if (entry.kind === "plugin") instance.active = !!saved?.enabled;
  return instance;
}

// Fresh instances for one room: addons keep room state, so they are never shared between rooms.
export function instantiateForRoom(registry, API, mode, state = {}) {
  const plugins = [];
  const libraries = [];
  const failed = [];
  const build = (entry, saved, target) => {
    try {
      target.push(createAddonInstance(entry, API, saved));
    } catch (error) {
      failed.push({ name: entry.name, error });
    }
  };
  for (const entry of registry.libraries) {
    if (!entry.error) build(entry, state.libraries?.[entry.name], libraries);
  }
  for (const entry of registry.plugins) {
    if (!entry.error && isAllowedIn(entry.metadata, API, mode)) build(entry, state.plugins?.[entry.name], plugins);
  }
  return { plugins, libraries, failed };
}

export function getVariableDefs(instance) {
  return instance?.[VARIABLES] ?? [];
}
