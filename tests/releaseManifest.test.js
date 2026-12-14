import test from "node:test";
import assert from "node:assert/strict";
import { ASSETS, makeManifest, withRepo } from "../scripts/release-manifest.js";

test("withRepo points every update URL to the repo's latest release", () => {
  const pkg = withRepo({ name: "x", version: "2.0.0", manifestUrl: "old" }, "me/fork");
  assert.equal(pkg.manifestUrl, "https://github.com/me/fork/releases/download/latest/manifest.json");
  assert.equal(pkg.packages.android.url, "https://github.com/me/fork/releases/download/latest/node-haxball-client-android.apk");
  assert.deepEqual(Object.keys(pkg.packages), Object.keys(ASSETS));
  assert.throws(() => withRepo(pkg, "not a repo"));
});

test("makeManifest has what the updaters read and requires every platform", () => {
  const pkg = withRepo({ name: "x", version: "2.0.0", scripts: {} }, "me/fork");
  assert.deepEqual(makeManifest(pkg), { name: "x", version: "2.0.0", packages: pkg.packages });
  assert.throws(() => makeManifest({ ...pkg, packages: { win: pkg.packages.win } }));
});
