// Speed budgets from the design: a typical note renders in under 100 ms in a warm process
// and under 0.5 s as a cold `mdplus render` (a fresh Node process).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { clearMathCache, noteIndex, renderFile } from "../dist/index.js";

const root = path.join(import.meta.dirname, "..");
const note = path.join(root, "test/fixtures/typical/typical.md");
const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];

test("bench: warm render < 100 ms", () => {
  renderFile(note);
  // Uncached: the math cache is cleared before each render, so KaTeX runs on every expression.
  const times = Array.from({ length: 20 }, () => { clearMathCache(); const t = performance.now(); renderFile(note); return performance.now() - t; });
  const cached = Array.from({ length: 20 }, () => { const t = performance.now(); renderFile(note); return performance.now() - t; });
  const m = median(times);
  console.log(`  warm: median ${m.toFixed(1)} ms over 20 renders (${median(cached).toFixed(1)} ms with the math cache, as in serve)`);
  assert.ok(m < 100, `warm render took ${m} ms`);
});

test("bench: cold render < 500 ms", (t) => {
  // On a loaded machine even an empty Node process is slow; then the budget cannot be judged.
  const base = median(Array.from({ length: 5 }, () => { const t0 = performance.now(); spawnSync(process.execPath, ["-e", "0"]); return performance.now() - t0; }));
  if (base > 100) return t.skip(`machine busy: an empty node process takes ${base.toFixed(0)} ms (normally ~40 ms)`);
  const times = Array.from({ length: 5 }, () => {
    const t = performance.now();
    const r = spawnSync(process.execPath, [path.join(root, "dist/cli.js"), "render", note, "-o", "-"], { encoding: "utf8", maxBuffer: 64e6 });
    assert.equal(r.status, 0, r.stderr);
    return { ms: performance.now() - t, kb: r.stdout.length / 1024 };
  });
  const m = median(times.map((x) => x.ms));
  console.log(`  cold: median ${m.toFixed(0)} ms over 5 runs; output ${times[0].kb.toFixed(0)} KB`);
  assert.ok(m < 500, `cold render took ${m} ms`);
});

// The target is 150 ms for the 40 notes of a real project (67 ms when this was written). This note
// is denser than those, so the list is held to what rendering the same notes takes.
test("bench: a list of 40 notes costs little more than rendering them, and < 20 ms when nothing changed", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-bench-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.copyFileSync(path.join(path.dirname(note), "mdplus.yaml"), path.join(dir, "mdplus.yaml"));
  for (let k = 0; k < 40; k++) fs.copyFileSync(note, path.join(dir, `n${k}.md`));
  const notes = await noteIndex(dir).list();
  assert.equal(notes.length, 40);
  const time = async (f) => { const t0 = performance.now(); await f(); return performance.now() - t0; };
  const first = [], again = [], renders = [];
  for (let k = 0; k < 7; k++) {
    const ix = noteIndex(dir);
    first.push(await time(() => ix.list())); again.push(await time(() => ix.list()));
    renders.push(await time(() => { for (const n of notes) renderFile(n.file, { fragment: true }); }));
  }
  const a = median(first), b = median(again), r = median(renders);
  console.log(`  list: median ${a.toFixed(0)} ms (the renders alone: ${r.toFixed(0)} ms), ${b.toFixed(1)} ms when nothing changed`);
  assert.ok(a < 1.5 * r + 20 && b < 20, `the list took ${a} ms, then ${b} ms; the renders ${r} ms`);
});
