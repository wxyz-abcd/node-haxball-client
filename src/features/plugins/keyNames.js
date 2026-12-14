// Values of node-haxball's VariableType.Keys: arrays of KeyboardEvent.code ("KeyC", "F8", "Numpad0"...).

// A Keys value as an array: old plugins may have saved a single code as a string.
export function normalizeKeys(value) {
  if (Array.isArray(value)) return value.filter((code) => typeof code === "string" && code);
  if (typeof value === "string" && value) return [value];
  return [];
}

const NAMED = {
  Space: "Space",
  Enter: "Enter",
  Tab: "Tab",
  Backspace: "Backspace",
  Escape: "Esc",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  IntlBackslash: "<",
  CapsLock: "Caps Lock",
  PageUp: "Page Up",
  PageDown: "Page Down",
  NumpadAdd: "Num +",
  NumpadSubtract: "Num -",
  NumpadMultiply: "Num *",
  NumpadDivide: "Num /",
  NumpadDecimal: "Num .",
  NumpadEnter: "Num Enter",
};

const MODIFIERS = { Control: "Ctrl", Shift: "Shift", Alt: "Alt", Meta: "Meta" };

// Short name of a key code for the UI: "KeyC" → "C", "Digit1" → "1", "ShiftLeft" → "Shift (L)".
export function keyLabel(code) {
  if (NAMED[code]) return NAMED[code];
  let m;
  if ((m = /^Key([A-Z])$/.exec(code))) return m[1];
  if ((m = /^Digit(\d)$/.exec(code))) return m[1];
  if ((m = /^Numpad(\d)$/.exec(code))) return `Num ${m[1]}`;
  if ((m = /^(Control|Shift|Alt|Meta)(Left|Right)$/.exec(code))) return `${MODIFIERS[m[1]]} (${m[2][0]})`;
  return code;
}
