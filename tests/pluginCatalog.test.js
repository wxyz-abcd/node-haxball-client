import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  CATALOG_REPO, CATALOG_URL, MAX_PREFILL_URL, catalogStatus, compareVersions, downloadCatalogPlugin, fetchCatalog, findFork,
  isValidGithubUser, publishUrl, usualFork,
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

test("publishUrl proposes a new file in the player's fork, or an edit when it is in the catalog", () => {
  const fork = { repo: "player/node-haxball-client-plugins", branch: "main" };
  const small = publishUrl("Mine", "let a = 1;", false, fork);
  assert.equal(small.prefilled, true);
  assert.equal(
    small.url,
    "https://github.com/player/node-haxball-client-plugins/new/main?filename=plugins%2FMine.js&value=let%20a%20%3D%201%3B",
  );
  const big = publishUrl("Mine", "x".repeat(MAX_PREFILL_URL), false, fork);
  assert.equal(big.prefilled, false);
  assert.ok(!big.url.includes("value="));
  assert.throws(() => publishUrl("Mine", "let a = 1;", false, null));
  const edit = publishUrl("Mine", "let a = 1;", true, null);
  assert.equal(edit.prefilled, false);
  assert.equal(edit.url, `https://github.com/${CATALOG_REPO}/edit/main/plugins/Mine.js`);
});

test("isValidGithubUser follows GitHub's rules", () => {
  for (const ok of ["a", "player", "dante-70", "A1".repeat(19) + "b"]) assert.ok(isValidGithubUser(ok), ok);
  for (const bad of ["", "-a", "a-", "a--b", "a b", "a/b", "x".repeat(40), null]) assert.ok(!isValidGithubUser(bad), String(bad));
});

// A fake GitHub API: repos by "owner/name", the catalog's forks and the users that exist.
function fakeGithub({ repos = {}, forks = [], users = [] }) {
  const asked = [];
  const fetchFn = async (url) => {
    const path = url.replace("https://api.github.com/", "").toLowerCase(); // GitHub ignores case
    asked.push(path);
    if (path.startsWith(`repos/${CATALOG_REPO}/forks`)) return response(JSON.stringify(forks));
    if (path.startsWith("repos/")) {
      const repo = repos[path.slice(6)];
      return repo ? response(JSON.stringify(repo)) : response("{}", 404);
    }
    if (path.startsWith("users/")) return users.includes(path.slice(6)) ? response("{}") : response("{}", 404);
    return response("{}", 500);
  };
  return { fetchFn, asked };
}

const forkOf = (owner, name = "node-haxball-client-plugins", branch = "main") => ({
  full_name: `${owner}/${name}`, fork: true, default_branch: branch, owner: { login: owner }, parent: { full_name: CATALOG_REPO },
});

test("findFork finds the player's fork, or tells there is none", async () => {
  const usual = fakeGithub({ repos: { "player/node-haxball-client-plugins": forkOf("player") } });
  assert.deepEqual(await findFork("Player", usual.fetchFn), { repo: "player/node-haxball-client-plugins", branch: "main" });
  assert.equal(usual.asked.length, 1);

  // A repository of their own with the catalog's name, and the fork under another name.
  const renamed = fakeGithub({
    repos: { "player/node-haxball-client-plugins": { full_name: "player/node-haxball-client-plugins", fork: false, owner: { login: "player" } } },
    forks: [forkOf("other"), forkOf("player", "node-haxball-client-plugins-1", "dev")],
  });
  assert.deepEqual(await findFork("player", renamed.fetchFn), { repo: "player/node-haxball-client-plugins-1", branch: "dev" });

  assert.equal(await findFork("player", fakeGithub({ users: ["player"] }).fetchFn), null);
  await assert.rejects(findFork("nobody", fakeGithub({}).fetchFn), (e) => e.code === "noUser");
  await assert.rejects(findFork("player", async () => response("{}", 403)), (e) => e.code === "rateLimited");
  await assert.rejects(findFork("player", async () => response("{}", 500)), /500/);
  assert.deepEqual(usualFork("player"), { repo: "player/node-haxball-client-plugins", branch: "main" });
});
