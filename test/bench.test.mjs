// Speed budgets from the design: a typical note renders in under 100 ms in a warm process
// and under 0.5 s as a cold `mdplus render` (a fresh Node process).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { clearMathCache, renderFile } from "../dist/index.js";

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
