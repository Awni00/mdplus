// mdplus check: diagnostics, exit codes, and that nothing is written.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { render, renderFile } from "../dist/index.js";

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

test("comments: lists every thread with its source line; hidden comments too", () => {
  const before = snapshot(path.join(root, "test"));
  const r = cli("comments", "test/golden/comments.md", "--set", "comments=hide");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, [
    'test/golden/comments.md:1: "holds for every $n$"',
    '  @awni: Say "non-asymptotic" here?',
    "  @claude: Agreed, with $n \\ge 1$ and *no* other condition.",
    "test/golden/comments.md:3: (point)",
    "  @claude: This sentence repeats the abstract.",
    "test/golden/comments.md:3: (point)",
    "  without an author",
    'test/golden/comments.md:6: "with a mark"',
    "  @awni: On the second line.",
    'test/golden/comments.md:9: "an item"',
    "  @awni: Check this.",
    'test/golden/comments.md:13: "cell"',
    "  @awni: In a table.",
    "",
  ].join("\n"));
  assert.match(r.stderr, /6 threads, 7 comments/);
  assert.equal(snapshot(path.join(root, "test")), before, "comments wrote files");
});

test("comments: hide leaves the highlighted text and no trace of the comments", () => {
  const r = cli("render", "test/golden/comments.md", "--set", "comments=hide", "-o", "-");
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /class="cm|non-asymptotic|mark\.cm/);
  assert.match(r.stdout, /A bound that holds for every /);
  assert.equal(cli("check", "test/golden/comments.md", "--set", "comments=sometimes").status, 1);
  // Threads on displays and ::: blocks: the blocks stay (numbered, titled), unmarked.
  const b = cli("render", "test/golden/block-threads.md", "--set", "comments=hide", "-o", "-");
  assert.equal(b.status, 0, b.stderr);
  assert.doesNotMatch(b.stdout, /class="[^"]*cm-|Why a sum|Merge with/);
  assert.match(b.stdout, /<span class="eqno">\(1\)<\/span>/);
  assert.match(b.stdout, /Theorem 1 <span class="env-title">\(Descent lemma\)<\/span>/);
  assert.doesNotMatch(b.stdout, /Use a log scale|Add standard deviations/);
  assert.match(b.stdout, /<figure class="figure" id="fig:a">/);
  assert.match(b.stdout, /<figure class="table" id="tab:r">\n<figcaption><span class="fig-label">Table 1\.<\/span> Results on the test set<\/figcaption>/);
});

test("check: suggestion marks that are not ones are warnings", () => {
  const r = cli("check", "test/fixtures/marks/marks.md");
  assert.equal(r.status, 0, "warnings only");
  assert.equal(r.stdout + r.stderr, [
    "test/fixtures/marks/marks.md:3: warning: {++ is not closed by ++} in its paragraph (a suggestion cannot cross a blank line)",
    "test/fixtures/marks/marks.md:6: warning: {~~…~~} without ~> is no suggestion: write {~~old~>new~~} (it shows as struck-through text)",
    "test/fixtures/marks/marks.md:6: warning: {-- is not closed by --} in its paragraph (a suggestion cannot cross a blank line)",
    "1 file checked: 0 errors, 3 warnings",
    "",
  ].join("\n"));
});

test("comments: suggestions say what they change", () => {
  const r = cli("comments", "test/golden/suggestions.md");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, [
    'test/golden/suggestions.md:1: replace "draft" → "final"',
    'test/golden/suggestions.md:3: replace "is guaranteed to converge" → "converges"',
    "  @claude: Shorter.",
    'test/golden/suggestions.md:3: replace "$\\eta < 2/L$" → "$\\eta \\le 1/L$"',
    "  @awni: The descent lemma needs $\\eta \\le 1/L$.",
    "  @claude: Agreed.",
    'test/golden/suggestions.md:5: delete "really "',
    "  @claude",
    'test/golden/suggestions.md:5: insert ", not only asymptotically"',
    "  @claude: Make it explicit.",
    'test/golden/suggestions.md:7: insert "without a thread"',
    'test/golden/suggestions.md:7: delete "unsigned"',
    "  no author",
    'test/golden/suggestions.md:9: replace "an *item*" → "a **point**"',
    "  @awni: Stronger.",
    'test/golden/suggestions.md:13: delete "cell"',
    "  @awni: Empty it.",
    'test/golden/suggestions.md:15: delete "gone"',
    "  @claude: Deletes.",
    'test/golden/suggestions.md:15: insert "added"',
    "  @claude: Inserts.",
    'test/golden/suggestions.md:17: "is drawn"',
    "  @claude: I would write {~~a~>b~~} or {++c++} here.",
    "",
  ].join("\n"));
  assert.match(r.stderr, /12 threads \(11 suggestions\), 11 comments/);
});

test("comments: hide shows suggestions as written (as if rejected)", () => {
  const r = cli("render", "test/golden/suggestions.md", "--set", "comments=hide", "-o", "-");
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /<(mark|del|ins)\b|converges<|not only asymptotically|final|a <strong>point/);
  assert.match(r.stdout, /<h2 id="a-draft-heading">A draft heading<\/h2>/);
  assert.match(r.stdout, /Gradient descent is guaranteed to converge for any step size/);
  assert.match(r.stdout, /The bound really holds for every/);
  assert.match(r.stdout, /A suggestion , one unsigned, and/);
});

test("render: a page whose only threads are on suggestions gets the comment layout and hover script", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-")), note = path.join(dir, "n.md");
  fs.writeFileSync(note, "Text {~~old~>new~~}{>>@claude: Why not?<<} here.\n");
  const r = cli("render", note, "-o", "-");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /class="layout[^"]* has-cm"/);
  assert.match(r.stdout, /mark\.sg del/);           // comments.css
  assert.match(r.stdout, /Clicking a highlight pins/);   // comments-hover.js
});

test("render: a page whose only threads are on whole blocks gets the comment styles and layout", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-")), note = path.join(dir, "n.md");
  fs.writeFileSync(note, "Text.\n\n$$ x $$ {>>@awni: Why?<<}\n");
  const r = cli("render", note, "-o", "-");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /class="layout[^"]* has-cm"/);
  assert.match(r.stdout, /\.cm-anchor \{ height: 0; \}/);
});

test("vscode: installs the bundled extension with the editor's command; says what to do without one", (t) => {
  const vsix = path.join(root, "mdplus.vsix"), made = !fs.existsSync(vsix);
  if (made) fs.writeFileSync(vsix, "");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-editor-"));
  t.after(() => { fs.rmSync(dir, { recursive: true, force: true }); if (made) fs.rmSync(vsix); });
  if (process.platform === "win32") return t.skip("the stand-in editor is a shell script");
  const editor = path.join(dir, "editor"), log = path.join(dir, "calls");
  fs.writeFileSync(editor, `#!/bin/sh\necho "$@" >> "${log}"\n`, { mode: 0o755 });
  const r = cli("vscode", "--editor", editor);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readFileSync(log, "utf8").trim().split("\n"), [`--install-extension ${vsix} --force`, "--uninstall-extension local.mdplus-preview"]);
  const none = cli("vscode", "--editor", path.join(dir, "no-such-editor"));
  assert.equal(none.status, 1);
  assert.ok(none.stderr.includes("Install from VSIX") && none.stderr.includes(vsix), none.stderr);
});

// A note in several files: main.md includes s/sec.md, whose reference needs main.md's theorem.
function splitNote(t, sec = "Section text, after @thm:a.{==here==}{>>@me: Ok?<<}\n") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-include-"));
  fs.mkdirSync(path.join(dir, "s"));
  fs.writeFileSync(path.join(dir, "main.md"), "::: theorem {#thm:a}\nT.\n:::\n\n[Section](s/sec.md){.include}\n");
  fs.writeFileSync(path.join(dir, "s/sec.md"), sec);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("check: a note's included files are checked with it, not on their own", (t) => {
  const dir = splitNote(t);
  let r = cli("check", dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /1 file checked: 0 errors/);
  r = cli("check", path.join(dir, "s/sec.md"));
  assert.equal(r.status, 1, "named alone, a section is checked alone");
  assert.match(r.stderr, /sec\.md:1: error: undefined reference @thm:a/);
});

test("check: the example note in three files is clean, and checked as one note", () => {
  const r = cli("check", "test/fixtures/include");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /1 file checked: 0 errors, 0 warnings/);
});

test("check: two files that include each other are both checked, with the cycle", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-cycle-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "a.md"), "A.\n\n[B](b.md){.include}\n");
  fs.writeFileSync(path.join(dir, "b.md"), "B.\n\n[A](a.md){.include}\n");
  const r = cli("check", dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /b\.md:3: error: include cycle: a\.md → b\.md → a\.md/);
  assert.match(r.stderr, /2 files checked/);
});

test("check: a problem in an included file is reported at its own file and line", (t) => {
  const dir = splitNote(t, "Fine.\n\nSee @thm:none.\n");
  const r = cli("check", path.join(dir, "main.md"));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /s\/sec\.md:3: error: undefined reference @thm:none/);
});

test("paths are rewritten once in what is drawn twice: a comment's two cards, a title and its reference", (t) => {
  const dir = splitNote(t, "Fine {==here==}{>>@a: see [k](k.md)<<}.\n");
  fs.writeFileSync(path.join(dir, "s", "k.md"), "K\n");
  const main = path.join(dir, "main.md"), links = [...renderFile(main).html.matchAll(/href="([^"]*k\.md)"/g)].map((m) => m[1]);
  assert.deepEqual(links, ["s/k.md", "s/k.md"]);
  fs.writeFileSync(path.join(dir, "i.png"), "x");
  const { html, diags } = render("::: definition* (An ![i](i.png)) {#def:u}\nText.\n:::\n\nSee @def:u.\n", main, { images: "serve", serveFile: (abs) => "/served/" + path.basename(abs) });
  assert.deepEqual(diags, []);
  assert.equal(html.match(/src="\/served\/i\.png"/g)?.length, 2);
});

test("comments: threads in included files are listed once, at their own file and line", (t) => {
  const dir = splitNote(t);
  const r = cli("comments", dir);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split("\n").filter((l) => l.includes(": \"here\""));
  assert.equal(lines.length, 1, r.stdout);
  assert.match(lines[0], /s\/sec\.md:1: "here"$/);
});
