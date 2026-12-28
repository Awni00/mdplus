// Comments made from the serve page: the source edits (add, reply, edit, delete, resolve, suggest, revise, accept, reject), and the endpoint
// with its token and its check that the page is not stale.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { applyEdit, render, rootOf } from "../dist/index.js";

const threadsOf = (src) => render(src, "", {}).threads;
const add = (src, l, pieces, text = "Why?", frac = 0) => applyEdit(src, [], { op: "add", l, pieces, frac, text }, "awni");

test("annotate: a plain selection is wrapped where it stands", () => {
  const r = add("One two three.\n\nFour five six.\n", [2, 3], [{ t: "five" }]);
  assert.deepEqual(r, { src: "One two three.\n\nFour {==five==}{>>@awni: Why?<<} six.\n", exact: true });
});

test("annotate: text across a line break, typographic quotes and dashes", () => {
  const src = 'He said "no" -- twice,\nand left.\n';
  assert.equal(add(src, [0, 2], [{ t: "“no” – twice, and" }]).src, '{=="no" -- twice,\nand==}{>>@awni: Why?<<} left.\n'.replace("{==", "He said {=="));
});

test("annotate: (c), 1..n and ... are found where they stand", () => {
  assert.deepEqual(add("Options (a), (b), (c) here.\n", [0, 1], [{ t: "(b), (c)" }]),
    { src: "Options (a), {==(b), (c)==}{>>@awni: Why?<<} here.\n", exact: true });
  assert.deepEqual(add("Sum over 1..n, wait... ok\n", [0, 1], [{ t: "1..n, wait… ok" }]),
    { src: "Sum over {==1..n, wait... ok==}{>>@awni: Why?<<}\n", exact: true });
});

test("annotate: math is matched by its TeX; emphasis markers are taken in", () => {
  const src = "A bound that holds for every $n \\ge 1$, with *no* assumption.\n";
  assert.equal(add(src, [0, 1], [{ t: "holds for every " }, { m: "n \\ge 1" }]).src,
    "A bound that {==holds for every $n \\ge 1$==}{>>@awni: Why?<<}, with *no* assumption.\n");
  assert.equal(add(src, [0, 1], [{ t: "no" }]).src, "A bound that holds for every $n \\ge 1$, with {==*no*==}{>>@awni: Why?<<} assumption.\n");
  assert.equal(add(src, [0, 1], [{ t: "with " }, { t: "no" }, { t: " assumption" }]).src,
    "A bound that holds for every $n \\ge 1$, {==with *no* assumption==}{>>@awni: Why?<<}.\n");
  // The comma after a formula is in the formula's no-break span on the page, so it can come as a piece of its own.
  assert.equal(add(src, [0, 1], [{ m: "n \\ge 1" }, { t: "," }, { t: " with" }]).src,
    "A bound that holds for every {==$n \\ge 1$, with==}{>>@awni: Why?<<} *no* assumption.\n");
});

test("annotate: of several matches, the one nearest the selection is taken", () => {
  const src = "the cat and the dog and the bird\n";
  assert.equal(add(src, [0, 1], [{ t: "the" }], "Which?", 0.5).src, "the cat and {==the==}{>>@awni: Which?<<} dog and the bird\n");
});

test("annotate: a selection that would cut markup becomes a point comment at the end of the block", () => {
  const src = "Some **bold text** here.\n\n## Title {#sec:t}\n";
  assert.deepEqual(add(src, [0, 1], [{ t: "Some " }, { t: "bold" }]), { src: "Some **bold text** here.{>>@awni: Why?<<}\n\n## Title {#sec:t}\n", exact: false });
  assert.equal(add(src, [0, 1], null).exact, false);
  assert.equal(add(src, [2, 3], [{ t: "nothing like this" }]).src, "Some **bold text** here.\n\n## Title{>>@awni: Why?<<} {#sec:t}\n");
});

test("annotate: comment text is kept on one line and cannot close the comment early", () => {
  assert.equal(add("Word.\n", [0, 1], [{ t: "Word" }], "a\nb <<} c").src, "{==Word==}{>>@awni: a b << } c<<}.\n");
  assert.throws(() => add("Word.\n", [0, 1], [{ t: "Word" }], "  "), /empty/);
  assert.throws(() => add("A {==word==}{>>@x: y<<} here.\n", [0, 1], [{ t: "word" }]), /overlaps/);
});

test("annotate: reply and resolve find the thread again, also among look-alikes", () => {
  const src = "> A {==word==}{>>@a: one<<} and {==word==}{>>@a: one<<}{>>@b: two<<} here.\n\nA point.{>>@a: three\nlines<<}\n";
  const th = threadsOf(src);
  assert.equal(th.length, 3);
  assert.equal(applyEdit(src, th, { op: "reply", thread: 1, text: "ok" }, "claude").src,
    src.replace("{>>@b: two<<}", "{>>@b: two<<}{>>@claude: ok<<}"));
  assert.equal(applyEdit(src, th, { op: "resolve", thread: 0 }, "x").src, src.replace("{==word==}{>>@a: one<<} and", "word and"));
  assert.equal(applyEdit(src, th, { op: "resolve", thread: 2 }, "x").src, src.replace("{>>@a: three\nlines<<}", ""));
  assert.throws(() => applyEdit(src, th, { op: "resolve", thread: 7 }, "x"), /no such thread/);
});

test("annotate: accept and reject a suggestion, which takes its whole thread along", () => {
  const src = "Descent {~~is guaranteed to converge~>converges~~}{>>@claude: Shorter.<<}{>>@awni: Yes.<<} for $\\eta$ {~~$< 2/L$~>$\\le 1/L$~~}{>>@awni:<<}.\n\n" +
    "The bound {--really --}{>>@claude:<<}holds, {--surely--}{>>@claude: Hedge.<<} here and {--there--}{>>@claude: Drop.<<}. It {++always ++}{>>@claude:<<}does.\n";
  const th = threadsOf(src), ap = (op, n) => applyEdit(src, th, { op, thread: n }, "x").src;
  assert.equal(th.length, 6);
  assert.equal(ap("accept", 0), src.replace("{~~is guaranteed to converge~>converges~~}{>>@claude: Shorter.<<}{>>@awni: Yes.<<}", "converges"));
  assert.equal(ap("reject", 0), src.replace("{~~is guaranteed to converge~>converges~~}{>>@claude: Shorter.<<}{>>@awni: Yes.<<}", "is guaranteed to converge"));
  assert.equal(ap("accept", 1), src.replace("{~~$< 2/L$~>$\\le 1/L$~~}{>>@awni:<<}", "$\\le 1/L$"));
  assert.equal(ap("accept", 2), src.replace("{--really --}{>>@claude:<<}", ""));
  assert.equal(ap("reject", 2), src.replace("{--really --}{>>@claude:<<}", "really "));
  // Nothing left between two spaces, or before punctuation: one space goes too.
  assert.equal(ap("accept", 3), src.replace(" {--surely--}{>>@claude: Hedge.<<}", ""));
  assert.equal(ap("accept", 4), src.replace(" {--there--}{>>@claude: Drop.<<}", ""));
  assert.equal(ap("accept", 5), src.replace("{++always ++}{>>@claude:<<}", "always "));
  assert.equal(ap("reject", 5), src.replace("{++always ++}{>>@claude:<<}", ""));
  // A suggestion is not resolved; deleting its first comment clears the text and keeps the name.
  assert.throws(() => ap("resolve", 0), /accepted or rejected/);
  const del = (n, k) => applyEdit(src, th, { op: "delete", thread: n, comment: k }, "x").src;
  assert.equal(del(0, 0), src.replace("{>>@claude: Shorter.<<}", "{>>@claude:<<}"));
  assert.equal(del(0, 1), src.replace("{>>@awni: Yes.<<}", ""));
  assert.equal(del(3, 0), src.replace("{>>@claude: Hedge.<<}", "{>>@claude:<<}"));
  assert.throws(() => del(1, 0), /already empty/);
  // Editing an empty signed comment puts the space back after the name.
  assert.equal(applyEdit(src, th, { op: "edit", thread: 1, comment: 0, text: "Lemma 2." }, "awni").src, src.replace("{>>@awni:<<}", "{>>@awni: Lemma 2.<<}"));
  // A suggestion without comments has a thread too: accepted, rejected, and replied to without
  // signing it (an empty unsigned comment first).
  const bare = "It {++always ++}does {--not --}hold.\n", bt = threadsOf(bare);
  assert.equal(bt.length, 2);
  assert.equal(applyEdit(bare, bt, { op: "accept", thread: 0 }, "x").src, "It always does {--not --}hold.\n");
  assert.equal(applyEdit(bare, bt, { op: "reject", thread: 1 }, "x").src, "It {++always ++}does not hold.\n");
  const re = applyEdit(bare, bt, { op: "reply", thread: 1, text: "Why?" }, "awni").src;
  assert.equal(re, "It {++always ++}does {--not --}{>><<}{>>@awni: Why?<<}hold.\n");
  assert.deepEqual(threadsOf(re)[1].comments, [{ by: "", text: "" }, { by: "awni", text: "Why?" }]);
  // A comment is not accepted.
  const hl = "A {==word==}{>>@a: one<<}.\n";
  assert.throws(() => applyEdit(hl, threadsOf(hl), { op: "accept", thread: 0 }, "x"), /not on a suggestion/);
});

// A suggestion from the page: [block source, selected pieces, new text, the mark written].
const SUGGEST = [
  ["Gradient descent is guaranteed to converge here.\n", [{ t: "is guaranteed to converge" }], "converges", "Gradient descent {~~is guaranteed to converge~>converges~~}{>>@awni:<<} here.\n"],
  ["Gradient descent is guaranteed to converge here.\n", [{ t: "guaranteed to converge" }], "sure to converge", "Gradient descent is {~~guaranteed~>sure~~}{>>@awni:<<} to converge here.\n"],
  ["The bound holds.\n", [{ t: "holds" }], "always holds", "The bound {++always ++}{>>@awni:<<}holds.\n"],
  ["The bound really holds.\n", [{ t: "really holds" }], "holds", "The bound {--really --}{>>@awni:<<}holds.\n"],
  ["The bound really holds.\n", [{ t: "really" }], "", "The bound {--really--}{>>@awni:<<} holds.\n"],
  ["For $\\eta < 2/L$ only.\n", [{ m: "\\eta < 2/L" }], "$\\eta \\le 1/L$", "For {~~$\\eta < 2/L$~>$\\eta \\le 1/L$~~}{>>@awni:<<} only.\n"],
  ["For all $x$ and $y$ here.\n", [{ t: "all " }, { m: "x" }, { t: " and " }, { m: "y" }], "all $x$ and $z$", "For all $x$ and {~~$y$~>$z$~~}{>>@awni:<<} here.\n"],
  // A half would cut the emphasis: the whole selection is the change.
  ["An *a b* item.\n", [{ t: "a b" }], "*a c*", "An {~~*a b*~>*a c*~~}{>>@awni:<<} item.\n"],
  ["## A draft heading {#sec:x}\n", [{ t: "draft" }], "final", "## A {~~draft~>final~~}{>>@awni:<<} heading {#sec:x}\n"],
  ["- In a list, an item continues.\n", [{ t: "an item" }], "a point", "- In a list, {~~an item~>a point~~}{>>@awni:<<} continues.\n"],
  // A code span and a link are one word each: never cut.
  ["Run `mdplus check note.md` now.\n", [{ t: "Run " }, { t: "mdplus check note.md" }], "Run `mdplus check a.md`", "Run {~~`mdplus check note.md`~>`mdplus check a.md`~~}{>>@awni:<<} now.\n"],
  ["See [the guide](a.md) here.\n", [{ t: "See " }, { t: "the guide" }, { t: " here" }], "See [a guide](a.md) here", "See {~~[the guide](a.md)~>[a guide](a.md)~~}{>>@awni:<<} here.\n"],
  ["Two lines\nof text.\n", [{ t: "lines of" }], "lines\nand more of", "Two lines\n{++and more ++}{>>@awni:<<}of text.\n"],
];

test("annotate: suggest writes the narrowest mark; reject gives the note back, accept the new text", () => {
  for (const [src, pieces, text, want] of SUGGEST) {
    const l = [0, src.trimEnd().split("\n").length];
    const r = applyEdit(src, [], { op: "suggest", l, pieces, frac: 0, text }, "awni").src;
    assert.equal(r, want, JSON.stringify([src, text]));
    const th = threadsOf(r);
    assert.equal(th.length, 1);
    assert.equal(applyEdit(r, th, { op: "reject", thread: 0 }, "x").src, src);
    const sel = applyEdit(src, [], { op: "source", l, pieces, frac: 0 }, "x").text;
    const direct = src.replace(sel, text), squash = (s) => s.replace(/ +/g, " ").replace(/ ([.,])/g, "$1");
    assert.equal(squash(applyEdit(r, th, { op: "accept", thread: 0 }, "x").src), squash(direct));
  }
});

test("annotate: source gives the selection's source; suggest refuses what it cannot write", () => {
  const src = "Take *the* sum of $x_i$ and `code` here.\n", go = (pieces, text, more = {}) => applyEdit(src, [], { op: "suggest", l: [0, 1], pieces, frac: 0, text, ...more }, "awni").src;
  assert.equal(applyEdit(src, [], { op: "source", l: [0, 1], pieces: [{ t: "the" }, { t: " sum of " }, { m: "x_i" }], frac: 0 }, "x").text, "*the* sum of $x_i$");
  assert.equal(go([{ t: "here" }], "there", { why: "Closer." }), src.replace("here", "{~~here~>there~~}{>>@awni: Closer.<<}"));
  assert.throws(() => go([{ t: "here" }], "here"), /unchanged/);
  assert.throws(() => go([{ t: "here" }], "a ~> b"), /CriticMarkup/);
  assert.throws(() => go([{ t: "here" }], "a {++b++}"), /CriticMarkup/);
  assert.throws(() => go([{ t: "here" }], "a\n\nb"), /blank line/);
  assert.throws(() => go([{ t: "here" }], "a\n- b"), /new block/);
  assert.throws(() => go([{ t: "here" }], "a\n===\nb"), /new block/);
  assert.throws(() => go([{ t: "here" }], "a\n***"), /new block/);
  assert.throws(() => go([{ t: "here" }], "a `b"), /unclosed/);
  assert.throws(() => go([{ t: "here" }], "a $b"), /unclosed/);
  assert.throws(() => go([{ t: "here" }], "there", { old: "hear" }), /changed/);
  assert.throws(() => applyEdit("## A heading\n", [], { op: "suggest", l: [0, 1], pieces: [{ t: "heading" }], frac: 0, text: "two\nlines" }, "a"), /heading/);
  const marked = "A {==word==}{>>@b: c<<} here.\n";
  assert.throws(() => applyEdit(marked, [], { op: "suggest", l: [0, 1], pieces: [{ t: "word" }], frac: 0, text: "x" }, "a"), /overlaps/);
});

test("annotate: revise writes a suggestion anew and keeps its thread", () => {
  const src = "Descent {~~is guaranteed to converge~>converges~~}{>>@claude: Shorter.<<}{>>@awni: Yes.<<} here, {++always ++}{>>@claude:<<}fast, {>>unsigned<<}.\n";
  const fix = "Descent {~~is guaranteed to converge~>converges~~}{>>unsigned<<} and {++always ++}{>>@claude:<<}fast.\n";
  const th = threadsOf(src), rv = (n, text, why, s = src, t = th) => applyEdit(s, t, { op: "revise", thread: n, text, why }, "claude").src;
  assert.equal(rv(0, "is sure to converge"), src.replace("{~~is guaranteed to converge~>converges~~}", "is {~~guaranteed~>sure~~}").replace("{>>@awni: Yes.<<} here", "{>>@awni: Yes.<<} to converge here"));
  assert.equal(rv(0, "converges", "Tighter."), src.replace("Shorter.", "Tighter."));
  assert.equal(rv(0, "converges", ""), src.replace("{>>@claude: Shorter.<<}", "{>>@claude:<<}"));
  assert.equal(rv(0, ""), src.replace("{~~is guaranteed to converge~>converges~~}", "{--is guaranteed to converge--}"));
  assert.equal(rv(1, "always quite ", "Why not."), src.replace("{++always ++}{>>@claude:<<}", "{++always quite ++}{>>@claude: Why not.<<}"));
  assert.throws(() => rv(1, ""), /insertion of nothing/);
  assert.throws(() => rv(0, "is guaranteed to converge"), /unchanged/);
  const ft = threadsOf(fix);
  assert.equal(rv(0, "converges", "Shorter.", fix, ft), fix.replace("{>>unsigned<<}", "{>>Shorter.<<}"));
});

test("serve: the page posts comments with its token; stale pages and other callers are refused", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-serve-"));
  const note = path.join(dir, "note.md");
  fs.writeFileSync(note, "A first sentence here.\n");
  const proc = spawn(process.execPath, [path.join(import.meta.dirname, "../dist/cli.js"), "serve", note, "--port", "4790", "--author", "tester"], { stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  const url = await new Promise((ok, fail) => { proc.stdout.on("data", (d) => { const m = /http:\S+/.exec(String(d)); if (m) ok(m[0]); }); proc.on("exit", () => fail(new Error("serve exited"))); });
  const origin = new URL(url).origin, page = new URL(url).pathname;
  const load = async () => { const html = await (await fetch(url)).text(); return { html, edit: JSON.parse(/window\.__mdplusEdit = (\{.*?\});/.exec(html)[1]) }; };
  const post = (body, token) => fetch(`${origin}/__mdplus/comment`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { "x-mdplus-token": token } : {}) }, body: JSON.stringify({ page, ...body }) });

  let { html, edit } = await load();
  assert.match(html, /<p data-l="0,1">/);
  const body = { op: "add", l: [0, 1], pieces: [{ t: "first sentence" }], text: "Sharper?" };
  assert.equal((await post({ ...body, rev: edit.rev })).status, 403, "no token");
  assert.equal((await post({ ...body, rev: edit.rev }, "0".repeat(32))).status, 403, "wrong token");
  assert.equal(fs.readFileSync(note, "utf8"), "A first sentence here.\n");

  let r = await post({ ...body, rev: edit.rev }, edit.token);
  assert.deepEqual([r.status, await r.json()], [200, { ok: true, exact: true }]);
  assert.equal(fs.readFileSync(note, "utf8"), "A {==first sentence==}{>>@tester: Sharper?<<} here.\n");

  r = await post({ op: "resolve", thread: 0, rev: edit.rev }, edit.token);
  assert.equal(r.status, 409, "the page is older than the note");
  ({ html, edit } = await load());
  assert.match(html, /<span class="cm-thread" data-a="\d" data-t="0">/);
  assert.equal((await post({ op: "reply", thread: 0, text: "Yes.", rev: edit.rev }, edit.token)).status, 200);
  ({ edit } = await load());
  assert.equal(fs.readFileSync(note, "utf8"), "A {==first sentence==}{>>@tester: Sharper?<<}{>>@tester: Yes.<<} here.\n");
  assert.equal((await post({ op: "edit", thread: 0, comment: 1, text: "Yes, done.", rev: edit.rev }, edit.token)).status, 200);
  ({ edit } = await load());
  assert.equal((await post({ op: "delete", thread: 0, comment: 0, rev: edit.rev }, edit.token)).status, 200);
  ({ edit } = await load());
  assert.equal(fs.readFileSync(note, "utf8"), "A {==first sentence==}{>>@tester: Yes, done.<<} here.\n");
  assert.equal((await post({ op: "resolve", thread: 0, rev: edit.rev }, edit.token)).status, 200);
  assert.equal(fs.readFileSync(note, "utf8"), "A first sentence here.\n");
  // Suggestions: accepted and rejected through the same endpoint.
  fs.writeFileSync(note, "A {~~first~>second~~}{>>@claude:<<} and {++third ++}{>>@claude: More.<<}sentence.\n");
  for (let k = 0; k < 50 && !(await load()).html.includes("sg-thread"); k++) await new Promise((r) => setTimeout(r, 50));
  ({ html, edit } = await load());
  assert.match(html, /<span class="cm-thread sg-thread" data-a="\d" data-old="" data-new="third " data-t="1">/);
  assert.equal((await post({ op: "accept", thread: 0, rev: edit.rev }, edit.token)).status, 200);
  ({ edit } = await load());
  assert.equal((await post({ op: "reject", thread: 0, rev: edit.rev }, edit.token)).status, 200);
  assert.equal(fs.readFileSync(note, "utf8"), "A second and sentence.\n");
  // Proposed from the page: the selection's source (nothing written), the suggestion, an edit of it.
  for (let k = 0; k < 50 && (await load()).html.includes("sg-thread"); k++) await new Promise((r) => setTimeout(r, 50));
  ({ edit } = await load());
  const sel = { l: [0, 1], pieces: [{ t: "second" }], frac: 0 };
  const src = await post({ op: "source", ...sel, rev: edit.rev }, edit.token);
  assert.deepEqual([src.status, await src.json()], [200, { ok: true, text: "second" }]);
  assert.equal(fs.readFileSync(note, "utf8"), "A second and sentence.\n");
  assert.equal((await post({ op: "suggest", ...sel, old: "second", text: "first", why: "Back.", rev: edit.rev }, edit.token)).status, 200);
  assert.equal(fs.readFileSync(note, "utf8"), "A {~~second~>first~~}{>>@tester: Back.<<} and sentence.\n");
  for (let k = 0; k < 50 && !(await load()).html.includes("sg-thread"); k++) await new Promise((r) => setTimeout(r, 50));
  ({ edit } = await load());
  assert.equal((await post({ op: "revise", thread: 0, text: "the first", why: "Back again.", rev: edit.rev }, edit.token)).status, 200);
  assert.equal(fs.readFileSync(note, "utf8"), "A {~~second~>the first~~}{>>@tester: Back again.<<} and sentence.\n");
  assert.deepEqual(fs.readdirSync(dir), ["note.md"], "serve wrote only the note");
});

test("serve: a comment on an included file's text is written to that file; a change of it makes the page stale", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-serve-inc-"));
  const note = path.join(dir, "note.md"), sec = path.join(dir, "s", "sec.md");
  fs.mkdirSync(path.join(dir, "s"));
  fs.writeFileSync(note, "Top.\n\n[S](s/sec.md){.include}\n");
  fs.writeFileSync(sec, "Section sentence here.\n");
  const proc = spawn(process.execPath, [path.join(import.meta.dirname, "../dist/cli.js"), "serve", note, "--port", "4791", "--author", "tester"], { stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  const url = await new Promise((ok, fail) => { proc.stdout.on("data", (d) => { const m = /http:\S+/.exec(String(d)); if (m) ok(m[0]); }); proc.on("exit", () => fail(new Error("serve exited"))); });
  const origin = new URL(url).origin, page = new URL(url).pathname;
  const load = async () => { const html = await (await fetch(url)).text(); return { html, edit: JSON.parse(/window\.__mdplusEdit = (\{.*?\});/.exec(html)[1]) }; };
  const post = (body, token) => fetch(`${origin}/__mdplus/comment`, { method: "POST", headers: { "content-type": "application/json", "x-mdplus-token": token }, body: JSON.stringify({ page, ...body }) });

  let { html, edit } = await load();
  assert.match(html, /<p data-l="3,4">Section sentence here\.<\/p>/, "lines of the spliced source");
  let r = await post({ op: "add", l: [3, 4], pieces: [{ t: "sentence" }], text: "Why?", rev: edit.rev }, edit.token);
  assert.deepEqual([r.status, await r.json()], [200, { ok: true, exact: true }]);
  assert.equal(fs.readFileSync(sec, "utf8"), "Section {==sentence==}{>>@tester: Why?<<} here.\n");
  assert.equal(fs.readFileSync(note, "utf8"), "Top.\n\n[S](s/sec.md){.include}\n", "the note is untouched");
  // The section changes on disk: the page drawn before is stale.
  ({ edit } = await load());
  fs.writeFileSync(sec, "Section changed.\n");
  r = await post({ op: "resolve", thread: 0, rev: edit.rev }, edit.token);
  assert.equal(r.status, 409);
  assert.equal(fs.readFileSync(sec, "utf8"), "Section changed.\n");
});

test("annotate: a comment on a whole display or ::: block is a new thread on the line that holds them", () => {
  const src = "$$\nx^2\n$$ {#eq:a}\n\n::: theorem (T) {#thm:t}\nBody.\n:::\n";
  const blk = (l, block, s = src) => applyEdit(s, [], { op: "add", l, pieces: null, block, text: "Why?" }, "awni");
  assert.deepEqual(blk([0, 3], "math"), { src: src.replace("{#eq:a}", "{#eq:a} {>>@awni: Why?<<}"), exact: true });
  assert.equal(blk([4, 7], "env").src, src.replace("{#thm:t}", "{#thm:t} {>>@awni: Why?<<}"));
  // A second comment is a thread of its own, not a reply.
  const twice = blk([0, 3], "math", blk([0, 3], "math").src).src;
  assert.match(twice, /\{>>@awni: Why\?<<\} \{>>@awni: Why\?<<\}/);
  assert.equal(threadsOf(twice).length, 2);
  assert.throws(() => blk([4, 6], "math"), /not in the source/);
  // Resolving takes the space before it, and leaves the label.
  const one = blk([0, 3], "math").src;
  assert.equal(applyEdit(one, threadsOf(one), { op: "resolve", thread: 0 }, "x").src, src);
});

test("annotate: a comment on a whole figure or table goes on its image line or caption line", () => {
  const src = "![Cap](a.png){#fig:a}\n\n| a |\n|---|\n| 1 |\n\n: Results\nover two lines {#tab:t}\n";
  const blk = (l, block, s = src) => applyEdit(s, [], { op: "add", l, pieces: null, block, text: "Why?" }, "awni");
  assert.deepEqual(blk([0, 1], "fig"), { src: src.replace("{#fig:a}", "{#fig:a} {>>@awni: Why?<<}"), exact: true });
  assert.equal(blk([6, 8], "tab").src, src.replace("{#tab:t}", "{#tab:t} {>>@awni: Why?<<}"), "a caption's last line");
  assert.throws(() => blk([2, 5], "tab"), /not in the source/);
  assert.throws(() => blk([2, 5], "fig"), /not in the source/);
  const one = blk([0, 1], "fig").src;
  assert.equal(threadsOf(one)[0].anchor, "Figure 1 (Cap)");
  assert.equal(applyEdit(one, threadsOf(one), { op: "resolve", thread: 0 }, "x").src, src);
});

test("annotate: a selection inside a display is a comment on the display", () => {
  const src = "Text.\n\n$$ f(x) = 1 $$\n";
  assert.equal(applyEdit(src, [], { op: "add", l: [2, 3], pieces: [{ m: " f(x) = 1 " }], block: "math", text: "Hm" }, "awni").src,
    "Text.\n\n$$ f(x) = 1 $$ {>>@awni: Hm<<}\n");
});

test("annotate: edit one comment keeps its author and place; delete one comment", () => {
  const src = "> A {==word==}{>>@a: one<<} and {==word==}{>>@a: one<<}{>>@b: two\nlines<<} here.\n\nA point.{>>no author<<}\n";
  const th = threadsOf(src);
  const edit = (thread, comment, text) => applyEdit(src, th, { op: "edit", thread, comment, text }, "claude").src;
  assert.equal(edit(1, 0, "uno"), src.replace("{>>@a: one<<}{>>@b", "{>>@a: uno<<}{>>@b"));
  assert.equal(edit(1, 1, "two,\n  in <<} one line"), src.replace("{>>@b: two\nlines<<}", "{>>@b: two, in << } one line<<}"));
  assert.equal(edit(2, 0, "an author now?"), src.replace("{>>no author<<}", "{>>an author now?<<}"));
  assert.throws(() => edit(0, 0, " \n"), /empty/);
  assert.throws(() => edit(0, 1, "x"), /no such comment/);
  const del = (s, thread, comment) => applyEdit(s, threadsOf(s), { op: "delete", thread, comment }, "x").src;
  assert.equal(del(src, 1, 1), src.replace("{>>@b: two\nlines<<}", ""));
  assert.equal(del(src, 1, 0), src.replace("{>>@a: one<<}{>>@b", "{>>@b"));
  // The only comment: the thread goes, as with resolve.
  assert.equal(del(src, 0, 0), src.replace("{==word==}{>>@a: one<<} and", "word and"));
  const blk = "$$\nx\n$$ {#eq:a} {>>@a: why?<<}\n";
  assert.equal(del(blk, 0, 0), "$$\nx\n$$ {#eq:a}\n");
});

test("annotate: the page gets each comment's source, for Edit", () => {
  const src = "A {==word==}{>>@a: is $\\alpha$ <needed>?<<}{>>plain\ntext<<}\n";
  const html = render(src, "", { sourceMap: true }).html;
  assert.match(html, /<span class="cm-c" data-a="\d" data-src="is \$\\alpha\$ &lt;needed&gt;\?">/);
  assert.match(html, /<span class="cm-c" data-src="plain text">/);
  assert.doesNotMatch(render(src, "", {}).html, / data-src="/, "not in a rendered file");
});

test("comments: a highlight and both copies of its card share the thread's number, for the hover link", () => {
  const src = "| a |\n|---|\n| {==cell==}{>>@a: one<<} |\n\nSome *{==em==}{>>@b: two<<}* and a point.{>>@c: three<<}\n";
  const { html } = render(src, "", {});
  for (const n of ["0", "1", "2"]) {
    assert.equal(html.match(new RegExp(`<mark class="cm[^"]*"[^>]* data-t="${n}"`, "g"))?.length, 1, `highlight ${n}`);
    assert.equal(html.match(new RegExp(`<span class="cm-thread" data-a="\\d" data-t="${n}"`, "g"))?.length, 2, `cards ${n}`);
  }
  assert.match(html, /\.cm-hot/, "the hover script");
  assert.doesNotMatch(render("No comments.\n", "", {}).html, /cm-hot/, "only on pages with threads");
});

test("comments: a thread in a callout's title has its cards outside the callout, a number and its line", () => {
  // Inside the title, a flex box and in a folding callout the <summary>, a card would stretch the
  // callout, sit beside the title's text and toggle the callout when clicked.
  for (const fold of ["", "-", "+"]) {
    const src = `Before.\n\n> [!note]${fold} {==Title==}{>>@a: one<<}{>>@b: two<<}\n> Body {==text==}{>>@a: three<<}.\n\nAfter.\n`;
    const { html, threads } = render(src, "", {});
    const title = /class="callout-title">(.*?)<\/(?:summary|div)>/s.exec(html)[1];
    assert.match(title, /<mark class="cm" data-a="\d" data-t="0">Title<\/mark>/);
    assert.doesNotMatch(title, /cm-thread/);
    assert.match(html, /<div class="cm-anchor"><div class="cm-cards"><span class="cm-thread" data-a="\d" data-t="0">.*?<\/span><\/div><\/div>\n<(details|div) class="callout /, "the margin card, in an anchor just before the callout");
    // The copy for narrow pages: after a callout that folds, which would hide it; else after the title.
    assert.match(html, fold ? /<\/div><\/details>\n<div class="cm-below"><span class="cm-thread" data-a="\d" data-t="0">/ : /<\/span><\/div><div class="cm-below"><span class="cm-thread" data-a="\d" data-t="0">.*?<\/div>\n<div class="callout-body">/);
    assert.deepEqual(threads.map((t) => [t.line, t.anchor]), [[3, "Title"], [4, "text"]]);
    // So the page can edit both.
    assert.equal(applyEdit(src, threads, { op: "resolve", thread: 0 }, "x").src, src.replace("{==Title==}{>>@a: one<<}{>>@b: two<<}", "Title"));
    assert.equal(applyEdit(src, threads, { op: "resolve", thread: 1 }, "x").src, src.replace("{==text==}{>>@a: three<<}", "text"));
    assert.doesNotMatch(rootOf(render(src, "", { set: ["comments=hide"] }).html), /class="cm|three|\bone\b/);
  }
});

test("comments: a thread in a ::: block's title has its cards outside the head, a number and its line", () => {
  const card = (n) => `<span class="cm-thread${n ? "" : " cm-title"}" data-a="\\d" data-t="${n}">.*?</span></span>`;
  for (const [kind, close] of [["theorem", null], ["proof", "div"], ["proof-", "details"], ["proof+", "details"]]) {
    const src = `Before.\n\n::: ${kind} (A {==title==}{>>@a: one<<}{>>@b: two<<} here) {#thm:x} {>>@a: three<<}\nBody {==text==}{>>@a: four<<}.\n:::\n`;
    const { html, threads } = render(src, "", {}), root = rootOf(html);
    const head = /<span class="env-head">(.*?)\.<\/span> /s.exec(root)[1];
    assert.match(head, /A <mark class="cm" data-a="\d" data-t="0">title<\/mark> here\)/);
    assert.doesNotMatch(head, /cm-thread/);
    assert.doesNotMatch(root, /<summary>(?:(?!<\/summary>).)*cm-thread/s, "a click on a card would toggle the proof");
    // The margin cards: the title's, then the block's, just before it, in one box (one float: each of
    // two would push down the head of an open proof, a float after them).
    assert.match(root, new RegExp(`<div class="cm-anchor"><div class="cm-cards">${card(0)}${card(1)}</div></div>\n<(div|details) class="env `));
    // The copies for narrow pages, in the same order: after the head paragraph, or after a proof.
    const below = `<div class="cm-below cm-below-block">${card(1)}</div>`;
    assert.match(root, new RegExp(`${close ? `</${close}>` : "</p>"}\n<div class="cm-below">${card(0)}</div>\n${below}`));
    // Source order, so that the page edits the right one; the block is named without its comments.
    const name = kind === "theorem" ? "Theorem 1" : "Proof";
    assert.deepEqual(threads.map((t) => [t.line, t.anchor]), [[3, "title"], [3, `${name} (A title here)`], [4, "text"]]);
    assert.equal(applyEdit(src, threads, { op: "resolve", thread: 0 }, "x").src, src.replace("{==title==}{>>@a: one<<}{>>@b: two<<}", "title"));
    assert.equal(applyEdit(src, threads, { op: "reply", thread: 0, text: "ok" }, "x").src, src.replace("two<<}", "two<<}{>>@x: ok<<}"));
    assert.equal(applyEdit(src, threads, { op: "resolve", thread: 1 }, "x").src, src.replace(" {>>@a: three<<}", ""));
    const hidden = rootOf(render(src, "", { set: ["comments=hide"] }).html);
    assert.doesNotMatch(hidden, /class="cm|cm-on|three|\bone\b/);
    assert.match(hidden, /A title here\)/);
  }
  // Nothing left of a title: no empty parentheses.
  assert.match(render("::: theorem ({++New++}{>>@a:<<})\nText.\n:::\n", "", { set: ["comments=hide"] }).html, /<span class="env-head">Theorem 1\.<\/span>/);
  // Alone, it does not mark the block; the same comment twice on the line: each is edited in its place.
  assert.doesNotMatch(rootOf(render("::: theorem ({==T==}{>>x<<})\nText.\n:::\n", "", {}).html), /cm-on/);
  const twice = "::: theorem (T{>>@a: x<<}) {>>@a: x<<}\nText.\n:::\n", { threads } = render(twice, "", {});
  assert.equal(applyEdit(twice, threads, { op: "resolve", thread: 0 }, "x").src, "::: theorem (T) {>>@a: x<<}\nText.\n:::\n");
  assert.equal(applyEdit(twice, threads, { op: "resolve", thread: 1 }, "x").src, "::: theorem (T{>>@a: x<<})\nText.\n:::\n");
});

test("::: titles: references in them are checked, at the line of the title", () => {
  const { diags } = render("Text.\n\n::: theorem (After @thm:none)\nOne\ntwo.\n:::\n", "", {});
  assert.deepEqual(diags.map((d) => [d.line, d.message]), [[3, "undefined reference @thm:none"]]);
});

test("comments: a display or ::: block lists the numbers of its threads, for the hover link", () => {
  const src = "A {==word==}{>>@a: one<<}.\n\n$$\na=b\n$$ {>>@b: two<<} {>>@c: three<<}\n\n::: theorem {>>@a: four<<}\nText.\n:::\n";
  const { html } = render(src, "", {});
  assert.match(html, /<div class="math-display cm-on" data-t="1 2" data-a="\d">/);
  assert.match(html, /<div class="env env-theorem cm-on" data-t="3" data-a="\d">/);
  for (const n of ["1", "2", "3"]) assert.equal(html.match(new RegExp(`<span class="cm-thread" data-a="\\d" data-t="${n}"`, "g"))?.length, 2, `cards ${n}`);
  // A page whose only threads are on blocks still gets the margin, the styles and the hover script.
  const only = render("$$\na=b\n$$ {>>@b: two<<}\n", "", {}).html;
  assert.match(only, /class="layout has-cm"/);
  assert.match(only, /\.cm-thread \{/);
  assert.match(only, /\.cm-hot/);
});

test("annotate: a line break in a suggestion is refused where it would end the line's block", () => {
  const revise = (src) => applyEdit(src, render(src, "", { sourceMap: true }).threads, { op: "revise", thread: 0, text: "two\nlines" }, "x").src;
  const sg = "a {~~old~>new~~}{>>@a: why<<} b";
  for (const src of [`Text.\n\n## ${sg}\n`, `::: theorem (${sg}) {#thm:a}\nText.\n:::\n`, `> [!note] ${sg}\n> Text.\n`, `- > [!note]- ${sg}\n  > Text.\n`, `| h |\n|---|\n| ${sg} |\n`])
    assert.throws(() => revise(src), /a line break would end/, src);
  assert.equal(revise(`${sg}\n`), "a {~~old~>two\nlines~~}{>>@a: why<<} b\n");
});

test("annotate: threads with the same text on one line: each edit reaches its own", () => {
  // [source, the thread on the page, what a reply to it gives]
  const same = "{>>@a: c<<}", to = "{>>@x: ok<<}";
  for (const [src, places] of [
    [`| h | i |\n|---|---|\n| {==T==}${same} | {==T==}${same} |\n`, [`{==T==}${same} |`, `| {==T==}${same} |\n`]],
    [`| h |\n|---|\n| 1 |\n\n: Cap${same} more {#tab:x} ${same}\n`, [`Cap${same}`, `} ${same}\n`]],                 // the caption's, then the table's
    [`::: theorem ({==T==}${same}) ${same}\nText.\n:::\n`, [`T==}${same}`, `) ${same}`]],                         // one is the end of the other
    [`A${same}{>>@b: d<<} and B${same}.\n`, [`A${same}{>>@b: d<<}`, `B${same}`]],                                 // or its start
    [`A {~~x~~}${same} and B${same}.\n`, [`A {~~x~~}${same}`, `B${same}`]],                                        // after a mark that is no suggestion
    [`A {==long\ntext==}${same} and B${same}.\n`, [`text==}${same}`, `B${same}`]],                                 // after one from the line above
  ]) {
    const { threads } = render(src, "", {});
    assert.equal(threads.length, 2);
    places.forEach((place, n) => {
      const at = src.indexOf(place) + place.lastIndexOf("<<}") + 3;
      assert.equal(applyEdit(src, threads, { op: "reply", thread: n, text: "ok" }, "x").src, src.slice(0, at) + to + src.slice(at), `${src} ${n}`);
    });
  }
});

test("comments: a mark that is no suggestion is reported once, in titles and captions too", () => {
  const t = "{==T==}{>>@a: c<<}";
  for (const src of [`> [!note] {~~x~~} ${t}\n`, "> [!note] {~~x~~}\n", `::: theorem (A {~~x~~} ${t})\nb\n:::\n`, "::: theorem (A {~~x~~})\nb\n:::\n", `::: theorem (A) {>>@a: {~~x~~}<<}\nb\n:::\n`, `Text {~~x~~} ${t}.\n`])
    assert.deepEqual(render(src, "", {}).diags.map((d) => [d.line, /is no suggestion/.test(d.message)]), [[1, true]], src);
});

test("callouts: a title that is only a comment, or that hiding comments empties, keeps the default one", () => {
  const title = (src, set = []) => /class="callout-title">.*?<span>(.*?)<\/span><\/div>/s.exec(render(src, "", { set }).html)[1];
  const src = "> [!note] {>>@a: c<<}\n> Text.\n", hide = ["comments=hide"];
  assert.match(title(src), /^Note <mark class="cm cm-point"/);
  assert.equal(title(src, hide), "Note");
  assert.equal(title("> [!note] {++New++}\n> Text.\n", hide), "Note");
  assert.match(title("> [!note] Own {>>@a: c<<}\n> Text.\n"), /^Own <mark/);
  assert.equal(applyEdit(src, render(src, "", {}).threads, { op: "resolve", thread: 0 }, "x").src, "> [!note]\n> Text.\n");
});

test("comments: a folding callout's cards for narrow pages come after it, also when it holds another", () => {
  const root = rootOf(render("> [!note]- {==Outer==}{>>@a: one<<}\n> Text.\n>\n> > [!tip]- {==Inner==}{>>@a: two<<}\n> > Text.\n\nAfter.\n", "", {}).html);
  const after = [...root.matchAll(/<\/details>\n<div class="cm-below"><span class="cm-thread" data-a="\d" data-t="(\d)"/g)].map((m) => m[1]);
  assert.deepEqual(after, ["1", "0"]);
});
