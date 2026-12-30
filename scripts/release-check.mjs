// Generated from dsh-plugin-sdk/scripts/release-check.mjs. Never publishes.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
const { values: flags } = parseArgs({
  options: {
    publish: { type: "boolean" },
    audit: { type: "boolean" },
    verify: { type: "boolean" },
  },
});
const read = (f) => JSON.parse(readFileSync(f, "utf8"));
const { name, version, devDependencies } = read("package.json");
const key = "@data-ai-platform/dsh-plugin-sdk",
  pin = devDependencies[key];
const lock = read("package-lock.json").packages;
assert.equal(lock[""].version, version);
assert.equal(lock[""].devDependencies[key], pin);
assert.match(name, /^dsh-(?:ai-[a-z0-9-]+|semantic-layer)$/);
assert.match(version, /^\d+\.\d+\.\d+$/);
const remote =
  /^https:\/\/codeload\.github\.com\/data-ai-platform\/dsh-plugin-sdk\/tar\.gz\/[0-9a-f]{40}$/.test(
    pin,
  );
if (remote) {
  const dep = lock["node_modules/" + key];
  assert.equal(dep.resolved, pin);
  assert.match(dep.integrity, /^sha512-/);
} else {
  assert.equal(pin, "file:../dsh-plugin-sdk");
  assert.ok(!flags.publish && !flags.audit, "Local SDK is for testing only");
}
const note = read("release-notes.json")[0];
assert.equal(note.version, version);
assert.ok(["routine", "feature", "important"].includes(note.level));
for (const lang of "en zh zh-Hant ja ko es fr de pt ru id vi".split(" "))
  assert.ok(note.text[lang]?.trim() && note.text[lang].length <= 220);
const stem = name + "-" + version,
  file = stem + ".tgz",
  path = "dist/" + file,
  bytes = readFileSync(path);
const exec = (cmd, ...args) =>
  execFileSync(cmd, args, { maxBuffer: 64 * 1024 * 1024 });
const entry = (f) => exec("tar", "-xOzf", path, "package/" + f);
const pkg = JSON.parse(entry("package.json"));
assert.deepEqual(pkg, read("package.json"));
assert.ok(!pkg.dependencies?.[key]);
const flat = name === "dsh-semantic-layer";
const client = flat ? "client.js" : "lib/client.js";
for (const f of [
  flat ? "index.js" : "lib/index.js",
  ...(flat ? ["src/index.js", "src/update-host.js"] : []),
  client,
  "cordis.patch.yml",
  "locale/en.json",
  "locale/zh.json",
]) {
  const data = entry(f);
  assert.ok(data.equals(readFileSync(f)), f + " differs from tested build");
  assert.doesNotMatch(
    data.toString(),
    /testdomery\.woa\.com|\/Users\/|(?:from |require\()["']@data-ai-platform\/dsh-plugin-sdk/,
  );
}
assert.match(
  entry(client).toString(),
  /data-ai-platform\.dsh\.home\.v1/,
);
assert.ok(
  exec("unzip", "-p", "dist/" + stem + "-mac.zip", file).equals(bytes),
  "Mac archive differs",
);
const digest = createHash("sha256").update(bytes).digest("hex");
const sum = digest + "  " + file + "\n";
if (flags.publish || flags.verify || flags.audit)
  assert.equal(readFileSync(path + ".sha256", "utf8"), sum);
else writeFileSync(path + ".sha256", sum);
console.log(sum.trim(), remote ? "pinned" : "LOCAL TEST");
async function get(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  assert.ok(r.ok, url + " HTTP " + r.status);
  return r;
}
if (flags.publish || flags.audit) {
  const registry = await (
    await get("https://registry.npmjs.org/" + name)
  ).json();
  const latest = registry["dist-tags"].latest;
  const same = registry.versions[version];
  if (flags.publish) {
    assert.ok(!same, "Version already published");
    const tuple = (v) => v.split(".").map(Number);
    for (const other of Object.keys(registry.versions).filter((v) =>
      /^\d+\.\d+\.\d+$/.test(v),
    )) {
      const order = tuple(version)
        .map((n, i) => n - tuple(other)[i])
        .find((n) => n);
      assert.ok(order > 0, "Must exceed " + other);
    }
    console.log("Stage only the verified tarball:", path);
  } else {
    assert.ok(same, "Registry version missing or still staged");
    assert.equal(latest, version, "npm latest mismatch");
    assert.ok(
      bytes.equals(
        Buffer.from(await (await get(same.dist.tarball)).arrayBuffer()),
      ),
      "npm bytes mismatch",
    );
    console.log("npm OK");
    const checks = await Promise.allSettled([
      ...[file, name + ".tgz"].map(async (asset) => {
        const r = await get(
          "https://github.com/data-ai-platform/" +
            name +
            "/releases/latest/download/" +
            asset,
        );
        assert.ok(
          bytes.equals(Buffer.from(await r.arrayBuffer())),
          asset + " mismatch",
        );
        console.log(asset, "GitHub OK");
      }),
      ...["awesome-dsh-plugin.com", "dshmarket.com"].map(async (host) => {
        const index = await (
          await get("https://" + host + "/index.json")
        ).json();
        const item = Object.values(index.plugins).find((p) => p.name === name);
        assert.ok(
          item?.versions.some(
            (v) => v.version === version && v.source.type === "npm",
          ),
          host + " index pending",
        );
        console.log(host, "indexed; verify desktop installation separately");
      }),
    ]);
    for (const c of checks)
      if (c.status === "rejected") {
        console.error(c.reason.message);
        process.exitCode = 1;
      }
  }
}
