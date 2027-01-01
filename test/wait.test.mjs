// mdplus comments --wait: returns when a comment starting with /agent calls, and only then.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";

const cli = path.join(import.meta.dirname, "../dist/cli.js");
const CALL = "Text.{>>@me: /agent<<}\n";
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const inTime = (p, what) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`too late: ${what}`)), 20000); })]).finally(() => clearTimeout(t)); };

// A folder with these files; `write` and `move` take paths in it.
function folder(t, files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-wait-"))), at = (f) => path.join(dir, f);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (f, text) => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), text); };
  for (const [f, text] of Object.entries(files)) write(f, text);
  return { dir, at, write, move: (a, b) => fs.renameSync(at(a), at(b)), remove: (f) => fs.rmSync(at(f), { recursive: true }) };
}
// Starts waiting. `listening`: it has looked once and found no call. `over`: what it printed, and its exit code.
function wait(t, { dir }, ...targets) {
  const p = spawn(process.execPath, [cli, "comments", ...targets, "--wait"], { cwd: dir });
  t.after(() => p.kill());
  let out = "", err = "", running = true, heard;
  const listening = new Promise((ok) => (heard = ok));
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => { err += d; if (/^waiting/m.test(err)) heard(); });
  const done = new Promise((ok) => p.on("close", (code) => { running = false; ok({ code, out: out.replaceAll("\\", "/"), err }); }));
  return { listening: () => inTime(listening, "first look"), over: () => inTime(done, "end"), running: () => running };
}
// Waits for `target`, makes the change, and expects a call from `where` (its first line), or an error.
async function hears(t, files, target, change, where) {
  const f = folder(t, files), w = wait(t, f, target);
  await w.listening();
  await change(f, w);
  const r = await w.over();
  if (where instanceof RegExp) { assert.equal(r.code, 2); assert.match(r.err, where); assert.equal(r.out, ""); return; }
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out.split("\n")[0], `${where}: (point)  <- calls /agent`);
}

test("comments: marks the threads that call the agent", (t) => {
  const thread = (...cs) => `{==x==}${cs.map((c) => `{>>${c}<<}`).join("")}\n\n`;
  const { dir } = folder(t, { "a.md": [
    ["@me: /agent fix this"], ["@me: /agent"], ["/agent unsigned"], ["@me: /Agent please"], ["@me: Why?", "@claude: So.", "@me: /agent Still no."], ["@me: /agent fix", "@me: And this."],
    ["@me: /agent fix", "@claude: Done."], ["@me: ask /agent"], ["@me: /agents"], ["@me: /agent/notes.md"], ["@me: `/agent`"], ["@me: @claude hi"],
  ].map((cs) => thread(...cs)).join("") });
  const r = spawnSync(process.execPath, [cli, "comments", "a.md"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const heads = r.stdout.split("\n").filter((l) => l.startsWith("a.md:"));
  assert.deepEqual(heads.map((l) => l.endsWith("  <- calls /agent")), [...Array(6).fill(true), ...Array(6).fill(false)]);
});

describe("comments --wait", { concurrency: 6 }, () => {
  test("an open call ends it at the start, with all threads of its note and no others", async (t) => {
    const f = folder(t, { "a.md": "{==one==}{>>@me: /agent Why?<<} and {==two==}{>>@me: Later.<<}\n", "b.md": "{==three==}{>>@me: Not this.<<}\n" });
    const r = await wait(t, f, ".").over();
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, 'a.md:1: "one"  <- calls /agent\n  @me: /agent Why?\na.md:1: "two"\n  @me: Later.\n');
    assert.doesNotMatch(r.err, /waiting/);
  });

  test("also in a note whose bibliography is missing, folder and all", async (t) => {
    const f = folder(t, { "a.md": `---\nbibliography: none/x.bib\n---\n${CALL}` });
    const r = await wait(t, f, "a.md").over();
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /^a\.md:4: \(point\)  <- calls \/agent$/m);
  });

  test("other comments and an answered call do not end it; a call in an included file does", (t) =>
    hears(t, { "main.md": "# Main\n\n[S](sec/s.md){.include}\n", "sec/s.md": "Text.\n" }, "main.md", async (f, w) => {
      f.write("sec/s.md", "Text.{>>@me: Hm.<<} And.{>>@me: /agent fix<<}{>>@claude: Fixed.<<}\n");
      await pause(3000);
      assert.ok(w.running(), "ended without a call");
      f.write("sec/s.md", CALL);
    }, "sec/s.md:1"));

  test("a file saved by replacing it, then written in place", (t) =>
    hears(t, { "n/a.md": "Text.\n" }, "n", async (f) => {
      f.write("n/a.tmp", "Text, edited.\n");
      f.move("n/a.tmp", "n/a.md");
      await pause(2500);
      f.write("n/a.md", CALL);
    }, "n/a.md:1"));

  test("an included file that did not exist", (t) =>
    hears(t, { "a.md": "[S](s.md){.include}\n" }, "a.md", (f) => f.write("s.md", CALL), "s.md:1"));

  test("a folder that is moved in, with a dot in its name", (t) =>
    hears(t, { "n/a.md": "Text.\n", "v1.1/c.md": CALL }, "n", (f) => f.move("v1.1", "n/v1.1"), "n/v1.1/c.md:1"));

  test("a folder that is replaced by another of its name", (t) =>
    hears(t, { "n/a.md": "Text.\n" }, "n", async (f) => { f.move("n", "old"); f.write("n/a.md", "Text.\n"); await pause(1500); f.write("n/a.md", CALL); }, "n/a.md:1"));

  test("notes that a new config lists (landing.include)", (t) =>
    hears(t, { "n/.tasks/x/plan.md": CALL, "n/.tasks/x/log.md": CALL }, "n", (f) => f.write("n/mdplus.yaml", "landing: { include: ['.tasks/**/plan.md'] }\n"), "n/.tasks/x/plan.md:1"));

  test("a config replaced by one with the same time", (t) => {
    const old = (f, text) => { f.write("n/mdplus.yaml", text); fs.utimesSync(f.at("n/mdplus.yaml"), 1e9, 1e9); };
    return hears(t, { "n/.tasks/plan.md": CALL }, "n", async (f) => { old(f, "landing: { include: [] }\n"); await pause(2500); old(f, "landing: { include: ['.tasks/**'] }\n"); }, "n/.tasks/plan.md:1");
  });

  test("notes that the list leaves out (landing.exclude), as links lead to them", (t) =>
    hears(t, { "n/mdplus.yaml": "landing: { exclude: [old] }\n", "n/old/d.md": "Text.\n" }, "n", (f) => f.write("n/old/d.md", CALL), "n/old/d.md:1"));

  test("while another note is saved all the time", (t) =>
    hears(t, { "n/a.md": "Text.\n", "n/b.md": "Text.\n" }, "n", async (f, w) => {
      f.write("n/a.md", CALL);
      const until = Date.now() + 10000;
      for (let i = 0; w.running(); i++) { assert.ok(Date.now() < until, "held up by the other note"); f.write("n/b.md", `${i}\n`); await pause(100); }
    }, "n/a.md:1"));

  test("a note named in another case, where that is the same file", async (t) => {
    const probe = folder(t, { "README.md": "" });
    if (!fs.existsSync(probe.at("readme.md"))) return t.skip("names differ by case here");
    await hears(t, { "README.md": "Text.\n" }, "readme.md", (f) => f.write("README.md", CALL), "readme.md:1");
  });

  test("a file whose time and size stay the same", (t) => {
    const old = (f, text) => { f.write("n/a.md", text); fs.utimesSync(f.at("n/a.md"), 1e9, 1e9); };
    return hears(t, { "n/a.md": "" }, "n", async (f) => { old(f, CALL.replace("/a", "/x")); await pause(2500); old(f, CALL); }, "n/a.md:1");
  });

  test("not while the call is being written", async (t) => {
    const f = folder(t, { "a.md": "Text.\n" }), w = wait(t, f, "a.md");
    await w.listening();
    // Beside another that is finished.
    let text = "/agent";
    for (let i = 0; i < 12; i++) { text += ` w${i}`; f.write("a.md", `One.{>>@me: /agent<<}\n\nText.{>>@me: ${text}<<}\n`); await pause(250); }
    assert.ok(w.running(), "taken half written");
    assert.equal((await w.over()).out, `a.md:1: (point)  <- calls /agent\n  @me: /agent\na.md:3: (point)  <- calls /agent\n  @me: ${text}\n`);
  });

  test("a folder in the place of a note, and a note in that of a folder, are errors", (t) => Promise.all([
    hears(t, { "a.md": "Text.\n" }, "a.md", (f) => { f.remove("a.md"); f.write("a.md/b.md", CALL); }, /EISDIR/),
    hears(t, { "n/a.md": "Text.\n" }, "n", (f) => { f.remove("n"); f.write("n", CALL); }, /ENOTDIR/),
  ]));

  test("a note or folder that is gone is an error", (t) => Promise.all([
    hears(t, { "a.md": "Text.\n" }, "a.md", (f) => f.remove("a.md"), /ENOENT.*a\.md/),
    hears(t, { "n/a.md": "Text.\n" }, "n", (f) => f.remove("n"), /ENOENT.*n'/),
    hears(t, { "m/a.md": "Text.\n", "n/b.md": "Text.\n" }, "m/a.md", (f) => f.remove("m"), /ENOENT.*a\.md/),
  ]));
});
