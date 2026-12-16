import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  CATALOG_URL, MAX_PREFILL_URL, catalogStatus, compareVersions, downloadCatalogPlugin, fetchCatalog, publishUrl,
} from "../src/features/plugins/pluginCatalog.js";

const sha = (text) => createHash("sha256").update(text).digest("hex");
const response = (body, status = 200) => new Response(body, { status });

test("compareVersions compares numbers as numbers", () => {
  assert.ok(compareVersions("1.10", "1.9") > 0);
  assert.ok(compareVersions("2.0", "10") < 0);
  assert.equal(compareVersions("3.0", "3"), 0);
  assert.ok(compareVersions("1.0.1", "1.0") > 0);
});

test("catalogStatus tells install, update and installed", () => {
  const entry = { name: "AvatarSync", version: "3.0" };
  assert.equal(catalogStatus(entry, []).status, "install");
  assert.equal(catalogStatus(entry, [{ name: "AvatarSync", metadata: { version: "2.4" } }]).status, "update");
  assert.equal(catalogStatus(entry, [{ name: "AvatarSync", metadata: { version: "3.0" } }]).status, "installed");
  assert.equal(catalogStatus(entry, [{ name: "AvatarSync", metadata: { version: "3.1" } }]).status, "installed");
  assert.equal(catalogStatus(entry, [{ name: "AvatarSync", error: "broken" }]).status, "update");
});

test("fetchCatalog keeps only well-formed entries", async () => {
  const good = { name: "Good", file: "Good.js", path: "plugins/Good.js", version: "1", sha256: "a".repeat(64), uses: ["internet", "evil"] };
  const index = {
    format: 1,
    plugins: [
      good,
      { ...good, name: "Bad", file: "../Bad.js", path: "plugins/../Bad.js" },
      { ...good, name: "Other", file: "Good.js" },
      { ...good, name: "NoHash", file: "NoHash.js", path: "plugins/NoHash.js", sha256: "x" },
    ],
  };
  let asked;
  const plugins = await fetchCatalog(async (url) => {
    asked = url;
    return response(JSON.stringify(index));
  });
  assert.equal(asked, `${CATALOG_URL}index.json`);
  assert.deepEqual(plugins.map((p) => p.name), ["Good"]);
  assert.deepEqual(plugins[0].uses, ["internet"]);
  await assert.rejects(fetchCatalog(async () => response("{}")), /format/);
  await assert.rejects(fetchCatalog(async () => response("", 404)), /404/);
});

test("downloadCatalogPlugin installs only the published file", async () => {
  const code = "module.exports = function (API) {};\n";
  const entry = { name: "P", file: "P.js", path: "plugins/P.js", sha256: sha(code) };
  assert.equal(await downloadCatalogPlugin(entry, async () => response(code)), code);
  await assert.rejects(downloadCatalogPlugin(entry, async () => response(code + "// changed")), (e) => e.code === "hashMismatch");
  // The hash is of the bytes: a byte order mark counts.
  const withBom = "﻿" + code;
  const bomEntry = { ...entry, sha256: sha(withBom) };
  await assert.doesNotReject(downloadCatalogPlugin(bomEntry, async () => response(withBom)));
});

test("publishUrl proposes a new file with the code, or an edit when it is in the catalog", () => {
  const small = publishUrl("Mine", "let a = 1;", false);
  assert.equal(small.prefilled, true);
  assert.match(small.url, /\/new\/main\?filename=plugins%2FMine\.js&value=let%20a%20%3D%201%3B$/);
  const big = publishUrl("Mine", "x".repeat(MAX_PREFILL_URL), false);
  assert.equal(big.prefilled, false);
  assert.ok(!big.url.includes("value="));
  const edit = publishUrl("Mine", "let a = 1;", true);
  assert.equal(edit.prefilled, false);
  assert.match(edit.url, /\/edit\/main\/plugins\/Mine\.js$/);
});
