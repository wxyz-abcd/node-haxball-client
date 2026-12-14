// Bridge to AppUpdatePlugin.java: installed version, download of the release APK and the system installer.
import { registerPlugin } from "@capacitor/core";
import { nativeFetch } from "./haxNet.js";

const AppUpdate = registerPlugin("AppUpdate");

export const getInstalledVersion = () => AppUpdate.getInfo().then((info) => info.versionName);
export const canInstall = () => AppUpdate.canInstall().then((r) => !!r.allowed);
export const openInstallSettings = () => AppUpdate.openInstallSettings();
export const cancelDownload = () => AppUpdate.cancel();

// Native HTTP: GitHub's release downloads don't allow the WebView's origin (CORS).
export async function fetchManifest(url) {
  const response = await nativeFetch(url, { headers: { "Cache-Control": "no-cache" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

// Android's answers about the installation: onInstallStatus({ status: "confirm" | "cancelled" | "failed", message }).
// "confirm": Android is asking the user. A successful update closes the app, so it has no event.
export function onInstallStatus(callback) {
  const handle = AppUpdate.addListener("installStatus", callback);
  return () => handle.then((h) => h.remove());
}

// Downloads the APK and hands it to Android; onProgress(received, total) while downloading.
export async function downloadAndInstall(url, onProgress) {
  const listener = await AppUpdate.addListener("progress", (e) => onProgress?.(e.received, e.total));
  try {
    await AppUpdate.downloadAndInstall({ url });
  } finally {
    listener.remove();
  }
}
