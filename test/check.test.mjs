// mdplus check: diagnostics, exit codes, and that nothing is written.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const root = path.join(import.meta.dirname, "..");
const cli = (...args) => spawnSync(process.execPath, [path.join(root, "dist/cli.js"), ...args], { cwd: root, encoding: "utf8" });
const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).sort().join("\n");

test("check: broken note reports every problem and exits 1", () => {
  const before = snapshot(path.join(root, "test"));
  const r = cli("check", "test/fixtures/broken/broken.md");
  assert.equal(r.status, 1);
  const expected = [
    ":3: error: Undefined control sequence: \\nosuch",
    ":3: error: Unexpected end of input",
    ":5: error: undefined reference @thm:missing",
    ":5: error: citation @nokey but no bibliography is configured",
    ":7: warning: label {#thm:wrong-prefix} is on a lemma",
    ":15: error: duplicate label {#thm:dup}",
    ':19: warning: unknown callout type "mystery"',
    ":22: error: image not found: nothere.png",
    ":24: error: a group mixes cross-references and citations",
  ];
  for (const e of expected) assert.ok(r.stderr.includes(e), `missing: ${e}\n${r.stderr}`);
  assert.match(r.stderr, /1 file checked: 8 errors, 2 warnings/);
  assert.equal(snapshot(path.join(root, "test")), before, "check wrote files");
});

test("check: clean notes exit 0; folders are searched", () => {
  const r = cli("check", "test/fixtures/tour");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /1 file checked: 0 errors/);
});

test("render -o - writes to stdout and nothing else", () => {
  const before = snapshot(path.join(root, "test"));
  const r = cli("render", "test/fixtures/tour/tour.md", "-o", "-");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^<!doctype html>/);
  assert.match(r.stdout, /data:image\/svg\+xml;base64,/); // the figure is packed in
  assert.equal(snapshot(path.join(root, "test")), before);
});

test("config prints settings with their sources", () => {
  const r = cli("config", "test/fixtures/tour/tour.md");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /config file: test\/fixtures\/tour\/mdplus.yaml/);
  assert.match(r.stdout, /^toc\s+true\s+\(test\/fixtures\/tour\/mdplus.yaml\)$/m);
  assert.match(r.stdout, /^title\s+"A tour of mdplus"\s+\(front matter\)$/m);
  assert.match(r.stdout, /^citations\s+"author-year"\s+\(default\)$/m);
});
