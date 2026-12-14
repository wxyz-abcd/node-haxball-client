// A stack of dismissable layers (popups, confirm dialogs...). Escape always dismisses only the
// layer opened last, and while any layer is open the key never reaches the game or the page
// below, so stacked popups close one at a time, in order.
import { useEffect, useRef } from "react";

export function createLayerStack() {
  const layers = [];

  const push = (dismiss) => {
    const layer = { dismiss };
    layers.push(layer);
    return () => {
      const i = layers.lastIndexOf(layer);
      if (i >= 0) layers.splice(i, 1);
    };
  };

  // Returns true when the event was consumed by a layer.
  const handleKeyDown = (e) => {
    if (e.key !== "Escape" || e.isComposing || layers.length === 0) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) layers[layers.length - 1].dismiss();
    return true;
  };

  return { push, handleKeyDown, size: () => layers.length };
}

const globalStack = createLayerStack();
let installed = false;

function install() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  // Capture phase on window runs before every other keydown listener (game input, React).
  window.addEventListener("keydown", globalStack.handleKeyDown, true);
}

export function pushLayer(dismiss) {
  install();
  return globalStack.push(dismiss);
}

// Registers a layer while `active` is true. `onDismiss` runs when Escape targets this layer.
export function useDismissable(onDismiss, active = true) {
  const ref = useRef(onDismiss);
  useEffect(() => {
    ref.current = onDismiss;
  });
  useEffect(() => {
    if (!active) return;
    return pushLayer(() => ref.current?.());
  }, [active]);
}
