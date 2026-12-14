// In-app updates for Android (the desktop app updates itself in main.js with updater/).
// The release manifest is the same one the desktop updater reads: package.json's "manifestUrl",
// with the APK in packages.android.url.

// "1.2.10" > "1.2.9"; pre-release suffixes ("1.3.0-beta") are ignored.
export function compareVersions(a, b) {
  const parts = (v) => String(v ?? "").split(".").map((p) => parseInt(p, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return Math.sign(d);
  }
  return 0;
}

/**
 * What to offer, given the release manifest and the installed version.
 * @returns {{ version: string, url: string } | null} null when there is nothing newer for Android.
 */
export function findAndroidUpdate(manifest, installedVersion) {
  const url = manifest?.packages?.android?.url;
  if (!url || !manifest.version) return null;
  return compareVersions(manifest.version, installedVersion) > 0 ? { version: manifest.version, url } : null;
}
