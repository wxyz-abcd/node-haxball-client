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

// The page where the player creates their fork of the catalog.
export const FORK_URL = `${REPO_URL}/fork`;

// A GitHub user name: letters, digits and single hyphens, not at either end, up to 39 characters.
export function isValidGithubUser(user) {
  return typeof user === "string" && /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/.test(user);
}

// Where the player's fork usually is: the catalog's name under their user.
export function usualFork(user) {
  return { repo: `${user}/${CATALOG_REPO.split("/")[1]}`, branch: "main" };
}

// The player's fork of the catalog, as { repo: "owner/name", branch }, or null when they have none.
// Throws { code: "noUser" } when the GitHub user does not exist, and { code: "rateLimited" } when
// GitHub refuses to answer: its public API, used without a token, allows 60 requests an hour per IP.
export async function findFork(user, fetchFn = fetch) {
  const api = async (path) => {
    const res = await fetchFn(`https://api.github.com/${path}`, { headers: { Accept: "application/vnd.github+json" } });
    if (res.status === 403 || res.status === 429) {
      throw Object.assign(new Error(`GitHub: HTTP ${res.status}`), { code: "rateLimited" });
    }
    return res;
  };
  const isOurs = (r) => r?.fork && r.owner?.login?.toLowerCase() === user.toLowerCase() &&
    (r.parent?.full_name === CATALOG_REPO || r.source?.full_name === CATALOG_REPO);
  const toFork = (r) => ({ repo: r.full_name, branch: r.default_branch || "main" });

  // Usually the fork keeps the catalog's name.
  const res = await api(`repos/${encodeURIComponent(user)}/${CATALOG_REPO.split("/")[1]}`);
  if (res.ok) {
    const r = await res.json();
    if (isOurs(r)) return toFork(r);
  } else if (res.status !== 404) {
    throw new Error(`GitHub: HTTP ${res.status}`);
  }

  // Otherwise (the player already had a repository with that name, or renamed it), the forks list.
  const forks = await api(`repos/${CATALOG_REPO}/forks?per_page=100&sort=newest`);
  if (!forks.ok) throw new Error(`GitHub: HTTP ${forks.status}`);
  const fork = (await forks.json()).find((r) => r.owner?.login?.toLowerCase() === user.toLowerCase());
  if (fork) return toFork(fork);

  const who = await api(`users/${encodeURIComponent(user)}`);
  if (who.status === 404) throw Object.assign(new Error(`GitHub user ${user} not found`), { code: "noUser" });
  return null;
}

// The GitHub page to propose a plugin as a pull request. `prefilled` tells whether the code went in
// the URL; when it is false the caller copies the code to the clipboard for the player to paste.
// - A plugin already in the catalog is proposed as an edit of its file in the catalog: GitHub forks
//   the catalog by itself on that page.
// - A new plugin is created in the player's fork (`fork`, from findFork), since the catalog's own
//   "new file" page asks to fork first and loses the file. GitHub then offers to open the pull
//   request ("Contribute").
export function publishUrl(name, code, inCatalog, fork) {
  const file = `plugins/${name}.js`;
  if (inCatalog) return { url: `${REPO_URL}/edit/main/${file}`, prefilled: false };
  if (!fork) throw new Error("A new plugin needs the player's fork");
  const base = `https://github.com/${fork.repo}/new/${fork.branch.split("/").map(encodeURIComponent).join("/")}?filename=${encodeURIComponent(file)}`;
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
