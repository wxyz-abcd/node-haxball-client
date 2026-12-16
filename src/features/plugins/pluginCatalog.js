// The plugin catalog: plugins published in the GitHub repository below, reviewed through pull
// requests. Its GitHub Action publishes index.json (name, version, SHA-256 of each file...) and the
// plugin files on GitHub Pages; the client lists that index, and installs a plugin only if the
// downloaded file has the hash the index gives.

export const CATALOG_REPO = "jerryoldson/node-haxball-client-plugins";
export const CATALOG_URL = "https://jerryoldson.github.io/node-haxball-client-plugins/";
const REPO_URL = `https://github.com/${CATALOG_REPO}`;

// GitHub's "new file" page takes the content in the URL; longer URLs get cut, so past this size the
// code goes to the clipboard and the player pastes it.
export const MAX_PREFILL_URL = 8000;

// What a plugin reaches beyond the game, as the catalog's `uses` lists it.
export const USES = ["internet", "files", "programs", "system", "modules"];

// Compares versions such as "1.2", "1.10.0" or "2.0-beta" part by part (numbers as numbers).
// Returns a negative number, 0 or a positive number.
export function compareVersions(a, b) {
  const pa = String(a ?? "").split(/[.\-+ ]/);
  const pb = String(b ?? "").split(/[.\-+ ]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? "0";
    const y = pb[i] ?? "0";
    const nx = /^\d+$/.test(x) ? Number(x) : NaN;
    const ny = /^\d+$/.test(y) ? Number(y) : NaN;
    const diff = !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : x.localeCompare(y);
    if (diff) return diff;
  }
  return 0;
}

// Only well-formed entries, so a bad index cannot make the client write odd file names.
function validEntry(p) {
  return (
    p && typeof p.name === "string" && typeof p.file === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}\.js$/.test(p.file) &&
    p.file === `${p.name}.js` && typeof p.path === "string" && p.path === `plugins/${p.file}` &&
    typeof p.sha256 === "string" && /^[0-9a-f]{64}$/.test(p.sha256)
  );
}

export async function fetchCatalog(fetchFn = fetch) {
  const res = await fetchFn(`${CATALOG_URL}index.json`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const index = await res.json();
  if (index?.format !== 1 || !Array.isArray(index.plugins)) throw new Error("Unknown catalog format");
  return index.plugins.filter(validEntry).map((p) => ({
    ...p,
    version: String(p.version ?? ""),
    author: String(p.author ?? ""),
    description: String(p.description ?? ""),
    uses: Array.isArray(p.uses) ? p.uses.filter((u) => USES.includes(u)) : [],
    minClientApi: Number.isInteger(p.minClientApi) ? p.minClientApi : null,
  }));
}

// bytes: an ArrayBuffer or typed array (a string is hashed as UTF-8).
export async function sha256Hex(bytes) {
  const data = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Downloads a catalog plugin and returns its code, after checking it is the file that was published.
export async function downloadCatalogPlugin(entry, fetchFn = fetch) {
  const res = await fetchFn(`${CATALOG_URL}${entry.path}`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  // The hash is of the file's bytes, as published (res.text() would drop a byte order mark).
  const bytes = await res.arrayBuffer();
  if ((await sha256Hex(bytes)) !== entry.sha256) {
    throw Object.assign(new Error("The downloaded file is not the published one"), { code: "hashMismatch" });
  }
  return new TextDecoder().decode(bytes);
}

// How a catalog plugin relates to the installed plugins: "install", "update", "installed" (same
// or newer version here), with the installed entry when there is one.
export function catalogStatus(entry, installed) {
  const local = installed.find((p) => p.name === entry.name && !p.error) ?? installed.find((p) => p.name === entry.name);
  if (!local) return { status: "install", local: null };
  const localVersion = local.metadata?.version;
  if (local.error || compareVersions(entry.version, localVersion) > 0) return { status: "update", local };
  return { status: "installed", local };
}

// The GitHub page to propose a plugin as a pull request. A plugin already in the catalog is
// proposed as an edit of its file; a new one as a new file. GitHub creates the player's fork and
// offers to open the pull request. `prefilled` tells whether the code went in the URL; when it is
// false the caller copies the code to the clipboard for the player to paste.
export function publishUrl(name, code, inCatalog) {
  const file = `plugins/${name}.js`;
  if (inCatalog) return { url: `${REPO_URL}/edit/main/${file}`, prefilled: false };
  const base = `${REPO_URL}/new/main?filename=${encodeURIComponent(file)}`;
  const withCode = `${base}&value=${encodeURIComponent(code)}`;
  return withCode.length <= MAX_PREFILL_URL ? { url: withCode, prefilled: true } : { url: base, prefilled: false };
}

// The plugin's code on GitHub, to read it before installing.
export function catalogSourceUrl(entry) {
  return `${REPO_URL}/blob/main/${entry.path}`;
}

// Opens a page in the player's browser (not inside the app).
export function openExternal(url) {
  if (window.nw?.Shell?.openExternal) window.nw.Shell.openExternal(url);
  else window.open(url, "_blank", "noopener");
}
