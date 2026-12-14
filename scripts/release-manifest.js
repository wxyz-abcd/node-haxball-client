// Release helpers for .github/workflows/release.yml (they also work locally).
//
//   node scripts/release-manifest.js set-repo <owner/repo>
//     Points package.json's manifestUrl and package URLs to that repository's "latest" release,
//     so the builds check for updates where they are published (e.g. a fork).
//   node scripts/release-manifest.js manifest <output file>
//     Writes the manifest.json the updaters read, from package.json (name, version, packages).
//   node scripts/release-manifest.js check-tag <tag>
//     Fails unless the tag is "v" + package.json's version.
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

// The file names the published updaters download: never change them, or installed apps stop updating.
export const RELEASE_TAG = "latest";
export const ASSETS = {
  win: "node-haxball-client-win.zip",
  linux64: "node-haxball-client-linux.zip",
  android: "node-haxball-client-android.apk",
};

const releaseUrl = (repo, file) => `https://github.com/${repo}/releases/download/${RELEASE_TAG}/${file}`;

export function withRepo(pkg, repo) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`Invalid repository: ${repo}`);
  const packages = Object.fromEntries(Object.entries(ASSETS).map(([platform, file]) => [platform, { url: releaseUrl(repo, file) }]));
  return { ...pkg, manifestUrl: releaseUrl(repo, "manifest.json"), packages };
}

export function makeManifest(pkg) {
  for (const platform of Object.keys(ASSETS)) {
    if (!pkg.packages?.[platform]?.url) throw new Error(`package.json has no packages.${platform}.url`);
  }
  return { name: pkg.name, version: pkg.version, packages: pkg.packages };
}

function main([command, arg]) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const pkgPath = path.join(root, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  if (command === "set-repo") {
    fs.writeFileSync(pkgPath, JSON.stringify(withRepo(pkg, arg), null, 2) + "\n");
    console.log(`Updates point to ${arg}`);
  } else if (command === "manifest") {
    fs.writeFileSync(arg, JSON.stringify(makeManifest(pkg), null, 2) + "\n");
    console.log(`Wrote ${arg} (version ${pkg.version})`);
  } else if (command === "check-tag") {
    if (arg !== `v${pkg.version}`) throw new Error(`Tag ${arg} does not match package.json version ${pkg.version}`);
    console.log(`Releasing ${pkg.version}`);
  } else {
    throw new Error("Usage: release-manifest.js set-repo <owner/repo> | manifest <file> | check-tag <tag>");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
