// Where the client runs: the NW.js desktop app or the Capacitor Android app.
// Code that differs between them asks here instead of checking window.nw or Capacitor itself.

export const isNW = typeof window !== "undefined" && typeof window.nw !== "undefined";
export const isAndroid = typeof window !== "undefined" && !!window.Capacitor?.isNativePlatform?.()
  && window.Capacitor.getPlatform?.() === "android";

// On-screen joystick and kick button: always on Android, and on other touch-only screens.
export function wantsTouchControls() {
  if (isAndroid) return true;
  return typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches
    && !window.matchMedia("(pointer: fine)").matches;
}

// Must finish before the app's modules load: several read window.API when imported.
export async function initPlatform() {
  if (isAndroid) {
    const { initNativeAPI } = await import("./android/initApi.js");
    initNativeAPI();
  }
}

// Captcha token for joining roomId (or a host token without it). Android only for now:
// on desktop the Recaptcha component does this inside an iframe.
export async function solveCaptcha(roomId) {
  if (!isAndroid) throw new Error("solveCaptcha is only available on Android");
  const { solveCaptcha: solve } = await import("./android/haxNet.js");
  return solve(roomId);
}

// In-app updates (Android). null elsewhere: the desktop app updates itself in main.js.
export async function getAppUpdater() {
  if (!isAndroid) return null;
  return import("./android/appUpdate.js");
}
