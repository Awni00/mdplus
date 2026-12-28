// The notes of a folder: which ones are listed, landing pages, and serve's addresses for them.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { landing, noteIndex, projectOf, render, resolveSettings } from "../dist/index.js";

// A folder with these files, removed after the test.
function tree(t, files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-notes-")));
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text); }
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
const rels = async (root) => (await noteIndex(root).list()).map((n) => n.rel).sort();
const page = async (root, dir = root) => (await landing(noteIndex(root), dir, (f) => `/${path.relative(root, f)}`)).html;
const main = (html) => html.slice(html.indexOf('<div id="mdplus-root"'), html.indexOf("<!--/mdplus-root-->"));

test("notes: titles from the front matter, the # heading and the file's name; counts include hidden comments", async (t) => {
  const root = tree(t, {
    "a.md": "---\ntitle: The $k$-th [note](x.md)\n---\nText.{>>one<<}\n", "b.md": "# A *b* heading{>>c<<}\n\n==x=={>>two<<}\n",
    "c-d.markdown": "Text.\n", "h.md": "---\ncomments: hide\n---\n# H\n\nText.{>>one<<}{>>reply<<}\n\nMore.{>>two<<}\n",
  });
  const l = Object.fromEntries((await noteIndex(root).list()).map((n) => [n.rel, n]));
  assert.equal(l["a.md"].text, "The k-th note");
  assert.match(l["a.md"].title, /^The <span class="katex">.*-th note$/, "math is drawn; no link inside the list's link");
  assert.deepEqual([l["b.md"].title, l["b.md"].text, l["b.md"].open], ["A <em>b</em> heading", "A b heading", 2]);
  assert.deepEqual([l["c-d.markdown"].title, l["c-d.markdown"].open], ["c-d", 0]);
  assert.equal(l["h.md"].open, 2);
});

test("notes: the list follows new, changed, renamed and deleted notes, and files they depend on", async (t) => {
  const root = tree(t, { "a.md": "# One\n", "m.md": "# $\\foo$\n", "mdplus.yaml": "macros: { define: { '\\foo': 'x' } }\n" }), ix = noteIndex(root);
  const titles = async () => (await ix.list()).map((n) => n.text);
  assert.deepEqual(await titles(), ["One", "\\foo"]);
  const later = (f, text) => { fs.writeFileSync(path.join(root, f), text); const s = Date.now() / 1000 + 5; fs.utimesSync(path.join(root, f), s, s); };
  later("a.md", "# Two\n"); later("b.md", "# New\n");
  assert.deepEqual(await titles(), ["Two", "New", "\\foo"]);
  fs.renameSync(path.join(root, "b.md"), path.join(root, "z.md")); fs.rmSync(path.join(root, "a.md"));
  later("mdplus.yaml", "macros: { define: { '\\foo': 'yy' } }\n");
  const l = await ix.list();
  assert.deepEqual(l.map((n) => n.rel), ["m.md", "z.md"]);
  assert.match(l[0].title, /<mi>y<\/mi><mi>y<\/mi>/);
});

test("notes: dot folders, node_modules and included files are left out; landing.include and exclude", async (t) => {
  const files = {
    "a.md": "[S](s/sec.md){.include}\n", "s/sec.md": "Text.\n", "s/own.md": "Text.\n", ".tasks/t.md": "T\n", ".tasks/deep/u.md": "U\n",
    ".venv/v.md": "V\n", "node_modules/p/README.md": "P\n", "drafts/d.md": "D\n", "x.txt": "X\n",
  };
  const root = tree(t, files);
  assert.deepEqual(await rels(root), ["a.md", "drafts/d.md", "s/own.md"]);
  const set = (yaml) => fs.writeFileSync(path.join(root, "mdplus.yaml"), yaml);
  set("landing: { include: ['.tasks/**'], exclude: drafts }\n");
  assert.deepEqual(await rels(root), [".tasks/deep/u.md", ".tasks/t.md", "a.md", "s/own.md"]);
  set("landing: { include: ['.tasks/deep', '**/*.md'], exclude: ['**/own.md'] }\n");
  assert.deepEqual(await rels(root), [".tasks/deep/u.md", "a.md", "drafts/d.md"], "** names no dot folder");
  // Served directly, a dot folder is a folder like any other.
  assert.deepEqual(await rels(path.join(root, ".venv")), ["v.md"]);
});

test("notes: the project is the config's folder, else the git root, else the note's folder", (t) => {
  const root = tree(t, { "repo/.git/HEAD": "", "repo/a/b/n.md": "", "conf/mdplus.yaml": "", "conf/a/n.md": "", "conf/own/.mdplus/config.yaml": "", "conf/own/x/n.md": "", "none/a/n.md": "", "conf/.tasks/doing/t.md": "" });
  const of = (d) => path.relative(root, projectOf(path.join(root, d)));
  assert.deepEqual(["repo/a/b", "conf/a", "conf/own/x", "none/a"].map(of), ["repo", "conf", "conf/own", "none/a"]);
  assert.equal(of("conf/.tasks/doing"), "conf/.tasks", "below a folder that is not listed: that folder");
  fs.writeFileSync(path.join(root, "conf/mdplus.yaml"), "landing: { include: ['.tasks/**'] }\n");
  assert.equal(of("conf/.tasks/doing"), "conf");
  // The user config is a fallback for settings, not a project.
  const user = path.join(process.env.XDG_CONFIG_HOME, "mdplus", "config.yaml");
  fs.writeFileSync(user, "toc: true\n");
  t.after(() => fs.rmSync(user, { force: true }));
  assert.equal(of("none/a"), "none/a");
});

test("notes: of the home folder, only the notes directly in it, unless it is named", async (t) => {
  const root = tree(t, { "home/x.md": "# X\n", "home/deep/y.md": "# Y\n", "home/repo/.git/HEAD": "", "home/repo/z.md": "# Z\n" }), was = process.env.HOME, home = path.join(root, "home");
  process.env.HOME = home;
  t.after(() => { process.env.HOME = was; });
  assert.equal(os.homedir(), home);
  assert.equal(projectOf(home), home);
  assert.deepEqual(await rels(home), ["x.md"]);
  assert.deepEqual(await rels(root), [], "and of a folder above it");
  const ix = noteIndex(home);
  assert.deepEqual(["x.md", "deep/y.md", "deep", ""].map((f) => ix.reaches(path.join(home, f))), [true, false, true, true]);
  assert.deepEqual((await noteIndex(home, {}, true).list()).map((n) => n.rel).sort(), ["deep/y.md", "repo/z.md", "x.md"]);
  assert.deepEqual(await rels(path.join(home, "repo")), ["z.md"]);
  // serve on a note there: the go-to box lists the same.
  const s = await serve(t, path.join(home, "x.md"));
  assert.deepEqual(JSON.parse((await s.get("/__mdplus/notes")).body).map((n) => n.file), ["x.md"]);
});

test("landing: the introduction is the first file of landing.intro that the folder has", async (t) => {
  const root = tree(t, { "readme.md": "# From the readme\n\nHello.{>>a<<}\n\n## Part\n", "n.md": "# A note\n", "s/x.md": "# X\n", "s/README.md": "# S\n" });
  let html = main(await page(root));
  assert.match(html, /<h1 class="title">From the readme<\/h1>\n<p class="byline n-about">mdplus-notes-\w+\/ · 3 notes<\/p>/);
  assert.match(html, /<a href="\/readme.md">Open readme.md · 1 open thread<\/a>/, "a count, and no card");
  assert.doesNotMatch(html, /cm-thread|class="toc"/);
  assert.doesNotMatch(html, /<li class="note"[^>]*><a href="\/readme.md"/, "not listed as well");
  // index.md goes first; then the README is a note like any other.
  fs.writeFileSync(path.join(root, "index.md"), "# From the index\n");
  html = main(await page(root));
  assert.match(html, /<h1 class="title">From the index<\/h1>/);
  assert.match(html, /<li class="note"[^>]*><a href="\/readme.md"/);
  const set = (yaml) => fs.writeFileSync(path.join(root, "mdplus.yaml"), yaml);
  set("landing: { intro: [n.md, index.md] }\nscopes:\n  - paths: ['s/*']\n    landing: { intro: [] }\n");
  assert.match(main(await page(root)), /<h1 class="title">A note<\/h1>/);
  html = main(await page(root, path.join(root, "s")));
  assert.match(html, /<nav class="crumbs" aria-label="Folders"><a href="\/">mdplus-notes-\w+<\/a><\/nav>\n<div class="crumb-acts"><button class="theme-toggle".*?<\/button><\/div>\n<\/div>\n<h1 class="title">s<\/h1>/s);
  assert.doesNotMatch(html, /n-intro/);
  assert.match(html, /href="\/s\/README.md"/);
});

test("landing: notes by folder; one alone in its folder joins those directly here; an empty folder says so", async (t) => {
  const root = tree(t, { "b.md": "# B\n", "one/a.md": "# A\n", "two/c.md": "# C\n", "two/deep/d.md": "# D{>>x<<}\n", "none/x.txt": "" });
  const html = main(await page(root)), li = [...html.matchAll(/<section[^>]*>|<a href="([^"]+)"(?: title|>(?=two<\/a> <span>2<))/g)].map((m) => m[1] ?? m[0]);
  assert.deepEqual(li, ["<section>", "/one/a.md", "/b.md", '<section data-name="two">', "/two", "/two/c.md", "/two/deep/d.md"]);
  assert.match(html, /<span class="n-sub">deep \/ <\/span>/);
  assert.match(html, /4 notes · 1 open thread</);
  assert.match(html, /<h2><button class="n-fold" type="button" aria-expanded="true" aria-label="Notes in two">.*?<span>2<\/span> <span class="n-open" title="1 open comment thread">/);
  assert.equal(html.match(/n-fold/g).length, 1, "only a folder with a heading folds");
  assert.ok(html.includes(`<div class="n-list" data-dir="${root}">`), "what is folded is kept for this folder, not for one with the same name elsewhere");
  assert.match(main(await page(root, path.join(root, "none"))), /0 notes.*No notes in this folder\./s);
});

test("landing: a note's description, else its subtitle, and its authors, for the list with details", async (t) => {
  const root = tree(t, {
    "a.md": "---\ntitle: A\nsubtitle: Not this\ndescription: On $\\mathcal{F}$, see [b](b.md) and [@k]{>>one<<}\nauthor: [Ada Lovelace, Claude (Opus 5.5 via Claude Code), '[Alan](https://x.org)']\n---\nText.{>>one<<}{>>reply<<}\n",
    "b.md": "---\ntitle: B\nsubtitle: A *sub*title\n---\n", "c.md": "# C\n\nAn opening paragraph.\n",
  });
  const l = Object.fromEntries((await noteIndex(root).list()).map((n) => [n.rel, n])), html = main(await page(root));
  const li = (f) => new RegExp(`<li class="note"[^>]*><a href="/${f}".*?</li>`, "s").exec(html)[0];
  assert.match(l["a.md"].desc.html, /^On <span class="nb"><span class="katex">.*see b and /);
  assert.equal(l["a.md"].open, 1, "one thread: neither the reply nor what is in the description counts");
  assert.deepEqual(l["a.md"].by, { html: "Ada Lovelace, Claude, Alan", text: "Ada Lovelace, Claude (Opus 5.5 via Claude Code), Alan" });
  assert.match(li("a.md"), /<span class="n-by" title="Ada Lovelace, Claude \(Opus 5.5 via Claude Code\), Alan">Ada Lovelace, Claude, Alan<\/span><time .*<\/svg>1<\/span>/);
  assert.match(li("a.md"), /data-info="on .*claude \(opus 5\.5/);
  assert.equal((li("a.md").match(/<a[ >]/g)).length, 1);
  assert.doesNotMatch(html, /cm-thread|data-tip/);
  assert.match(li("b.md"), /<p class="n-desc">A <em>sub<\/em>title<\/p><p class="n-meta"><time/);
  assert.doesNotMatch(li("c.md"), /n-desc|n-by|opening/);
  assert.match(await page(root), /KaTeX_Caligraphic[^}]*src:url\(data:font/);
});

test("description: a known key that a note's own page does not show, checked like its text", () => {
  const of = (d) => render(`---\ntitle: T\n${d}---\nText.\n`, "/n/a.md", {});
  const r = of("description: Some *words*\n");
  assert.deepEqual(r.diags, []);
  assert.equal(r.html, of("").html);
  assert.deepEqual(of("description: $\\nope$\n").diags.map((d) => d.level), ["error"]);
});

test("landing: a title with math gets KaTeX's styles though the introduction has none", async (t) => {
  const root = tree(t, { "index.md": "# Plain\n", "n.md": "# On $\\mathcal{F}$\n" });
  const html = await page(root);
  assert.match(html, /KaTeX_Caligraphic[^}]*src:url\(data:font/);
  assert.match(html, /\.katex/);
});

test("landing: the setting is checked, and a note's front matter cannot set it; render adds nothing to a page", () => {
  const messages = (yaml) => resolveSettings("", `---\n${yaml}\n---\n`, {}).diags.map((d) => d.message);
  assert.match(messages("landing: { intro: [] }")[0], /"landing" has no effect in front matter/);
  const set = (v) => resolveSettings("", "", { set: [v] });
  assert.match(set("landing={ intro: [docs/a.md, b.md] }").diags[0].message, /landing\.intro must be a list of file names, without folders, not "docs\/a.md"/);
  assert.deepEqual(set("landing={ intro: [docs/a.md, b.md] }").settings.landing.intro, ["b.md"]);
  assert.match(set("landing={ hide: x }").diags[0].message, /unknown setting "landing.hide"/);
  assert.match(set("landing=3").diags[0].message, /landing must be a mapping/);
  assert.doesNotMatch(render("# T\n", "/n/a.md", {}).html, /crumbs|mdplus-list/);
});

// ---------- serve ----------

let port = 4810;
async function serve(t, target, ...args) {
  const proc = spawn(process.execPath, [path.join(import.meta.dirname, "../dist/cli.js"), "serve", target, "--port", String(port += 25), ...args], { stdio: ["ignore", "pipe", "ignore"] });
  t.after(() => proc.kill());
  const url = await new Promise((ok, fail) => { proc.stdout.on("data", (d) => { const m = /http:\S+/.exec(String(d)); if (m) ok(m[0]); }); proc.on("exit", () => fail(new Error("serve exited"))); });
  const { origin, pathname } = new URL(url);
  // As sent: fetch would tidy the path and set the Host header itself.
  const get = (p, headers = {}) => new Promise((ok, fail) => http.get({ host: "127.0.0.1", port: new URL(url).port, path: p, headers }, (res) => {
    let body = ""; res.on("data", (d) => (body += d)); res.on("end", () => ok({ status: res.statusCode, to: res.headers.location, body }));
  }).on("error", fail));
  return { origin, pathname, get };
}
const project = { "mdplus.yaml": "toc: false\n", "notes/a.md": "# A\n\n[b](../other/b.md) ![p](../img/p.svg)\n", "notes/sub/c.md": "# C\n", "other/b.md": "# B\n", "other/data.csv": "1\n", "img/p.svg": "<svg/>", ".secret/k.md": "# K\n", "x.txt": "X" };

test("serve: a folder's landing pages; a link that leaves it is explained", async (t) => {
  const root = tree(t, project), s = await serve(t, path.join(root, "notes"));
  assert.equal(s.pathname, "/notes/");
  assert.equal((await s.get("/")).to, "/notes/");
  assert.equal((await s.get("/notes")).to, "/notes/");
  assert.equal((await s.get("/notes/sub")).to, "/notes/sub/");
  const top = await s.get("/notes/");
  assert.match(top.body, /<h1 class="title">notes<\/h1>/);
  assert.doesNotMatch(main(top.body), /crumbs|other/);
  assert.match((await s.get("/notes/sub/")).body, /<nav class="crumbs" aria-label="Folders"><a href="\/notes\/">notes<\/a><\/nav>/);
  const note = (await s.get("/notes/a.md")).body;
  assert.match(note, /<nav class="crumbs" aria-label="Folders" data-file="a.md"><a href="\/notes\/">notes<\/a><\/nav>\n<div class="crumb-acts"><button class="goto"/);
  assert.equal((await s.get(/<img src="([^"]+)"/.exec(note)[1])).body, "<svg/>", "an image a page uses, from anywhere");
  const out = await s.get("/other/b.md");
  assert.equal(out.status, 404);
  assert.match(out.body, /outside the folder being served.*mdplus serve/);
  assert.deepEqual(JSON.parse((await s.get("/__mdplus/notes")).body), [{ file: "a.md", title: "A", open: 0, href: "/notes/a.md" }, { file: "sub/c.md", title: "C", open: 0, href: "/notes/sub/c.md" }]);
});

test("serve: a single note reaches the project's notes, and no other file outside its folder", async (t) => {
  const root = tree(t, project), out = tree(t, { "z.md": "# Z\n", "d/y.md": "# Y\n" });
  fs.symlinkSync(path.join(out, "d"), path.join(root, "linked"));
  const s = await serve(t, path.join(root, "notes/sub/c.md"));
  assert.equal(s.pathname, "/notes/sub/c.md");
  assert.equal((await s.get("/")).to, "/notes/sub/c.md");
  assert.match((await s.get("/notes/a.md")).body, /<h1 class="title">A<\/h1>/);
  assert.match((await s.get("/other/b.md")).body, /<h1 class="title">B<\/h1>/);
  assert.match((await s.get("/other/")).body, /class="n-list"/);
  for (const p of ["/x.txt", "/mdplus.yaml", "/other/data.csv", "/.secret/k.md", "/.secret/", "/linked/y.md", "/%2e%2e/z.md", `/..%2f${path.basename(out)}%2fz.md`, "/notes/..%2f.secret/k.md", "/nothing.md"])
    assert.equal((await s.get(p)).status, 404, p);
});

test("serve: only a local Host is answered; a comment cannot go to a landing page", async (t) => {
  const root = tree(t, project), s = await serve(t, root);
  assert.equal(s.pathname, "/");
  for (const p of ["/", "/notes/a.md", "/__mdplus/notes", "/__mdplus/events?page=/"]) assert.equal((await s.get(p, { host: "evil.example" })).status, 403, p);
  for (const host of ["localhost.evil.example", "127.0.0.1.evil.example:4810"]) assert.equal((await s.get("/", { host })).status, 403, host);
  assert.equal((await s.get("/", { host: "localhost:1" })).status, 200);
  const { token, rev } = JSON.parse(/window\.__mdplusEdit = (\{.*?\});/.exec((await s.get("/notes/a.md")).body)[1]);
  assert.doesNotMatch((await s.get("/notes/")).body, /__mdplusEdit = /);
  const r = await fetch(`${s.origin}/__mdplus/comment`, { method: "POST", headers: { "x-mdplus-token": token }, body: JSON.stringify({ page: "/notes/", op: "add", l: [0, 1], pieces: [{ t: "A" }], text: "x", rev }) });
  assert.equal(r.status, 404);
});

test("serve: a landing page follows its notes live", async (t) => {
  const root = tree(t, project), s = await serve(t, root);
  await s.get("/");
  const stop = new AbortController(), events = await fetch(`${s.origin}/__mdplus/events?page=/`, { signal: stop.signal }), reader = events.body.getReader();
  t.after(() => stop.abort());
  let text = "";
  const until = async (re) => { for (const end = Date.now() + 8000; Date.now() < end && !re.test(text);) { const r = await Promise.race([reader.read(), new Promise((ok) => setTimeout(ok, 500, null))]); if (r?.value) text += new TextDecoder().decode(r.value); else if (r === null) break; } return re.test(text); };
  const pending = async (re) => { for (let k = 0; k < 16; k++) if (await until(re)) return true; return false; };
  await pending(/connected/);
  fs.writeFileSync(path.join(root, "notes/new.md"), "# Brand new\n");
  assert.ok(await pending(/event: update\ndata: .*Brand new/), "a new note");
  fs.mkdirSync(path.join(root, "fresh"));
  await new Promise((ok) => setTimeout(ok, 400));
  fs.writeFileSync(path.join(root, "fresh/f.md"), "# In a new folder\n");
  assert.ok(await pending(/In a new folder/), "a note in a new folder");
});
