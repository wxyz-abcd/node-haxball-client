import test from "node:test";
import assert from "node:assert/strict";
import { compareVersions, findAndroidUpdate } from "../src/features/update/appUpdate.js";

test("compareVersions compares numerically, part by part", () => {
  assert.equal(compareVersions("1.2.10", "1.2.9"), 1);
  assert.equal(compareVersions("1.2.0", "1.2"), 0);
  assert.equal(compareVersions("1.2.0", "1.3.0"), -1);
  assert.equal(compareVersions("2.0.0-beta", "1.9.9"), 1);
});

const manifest = (version, android = true) => ({
  version,
  packages: android ? { android: { url: "https://example.com/app.apk" } } : { win: { url: "x" } },
});

test("findAndroidUpdate offers only newer versions that have an APK", () => {
  assert.deepEqual(findAndroidUpdate(manifest("1.3.0"), "1.2.0"), { version: "1.3.0", url: "https://example.com/app.apk" });
  assert.equal(findAndroidUpdate(manifest("1.2.0"), "1.2.0"), null);
  assert.equal(findAndroidUpdate(manifest("1.1.0"), "1.2.0"), null);
  assert.equal(findAndroidUpdate(manifest("1.3.0", false), "1.2.0"), null);
  assert.equal(findAndroidUpdate(null, "1.2.0"), null);
});
