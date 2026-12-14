// UI translations. The English text is the key: t("Leave room?") returns the text in the current
// language, or the English text itself when there is no translation for it.
// Placeholders are written {name} and filled from vars: t("Imported \"{name}\".", { name }).
// The in-game texts (chat notices from node-haxball) come from node-haxball's own language files.
import { useSyncExternalStore } from "react";
import spanish from "./spanish.js";
import portuguese from "./portuguese.js";
import turkish from "./turkish.js";

const DICTIONARIES = { spanish, portuguese, turkish };

function savedLanguage() {
  try {
    return JSON.parse(localStorage.getItem("playerData"))?.language || "english";
  } catch {
    return "english";
  }
}

let current = typeof localStorage !== "undefined" ? savedLanguage() : "english";
const listeners = new Set();

export function getLanguage() {
  return current;
}

export function setLanguage(language) {
  const next = language || "english";
  if (next === current) return;
  current = next;
  listeners.forEach((listener) => listener());
}

export function subscribeLanguage(listener) {
  return subscribe(listener);
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function t(text, vars) {
  const translated = DICTIONARIES[current]?.[text] ?? text;
  if (!vars) return translated;
  return translated.replace(/\{(\w+)\}/g, (match, name) => (name in vars ? String(vars[name]) : match));
}

// Returns t and re-renders the component when the language changes.
export function useT() {
  useSyncExternalStore(subscribe, getLanguage, getLanguage);
  return t;
}
