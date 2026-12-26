// Plugins: fenced blocks drawn by the fixture plugins that test/setup.mjs installs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { applyEdit, parseFenceInfo, prefixIds, prepare, render, rootOf } from "../dist/index.js";

const root = path.join(import.meta.dirname, "..");
const cli = (...args) => spawnSync(process.execPath, [path.join(root, "dist/cli.js"), ...args], { cwd: root, encoding: "utf8" });
const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-plugins-")); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const draw = async (src, file = "", opts = {}) => { await prepare(src, file); return render(src, file, { images: "link", ...opts }); };

test("plugins: errors and warnings come at the note's lines; failed blocks show as code with the error", (t) => {
  const dir = tmp(t), note = path.join(dir, "n.md");
  fs.writeFileSync(note, [
    "```upper", "fine", "WARN here", "BAD here", "```", "",        // 1-5
    "```boom", "x", "```", "",                                    // 7-9
    "```old", "x", "```", "",                                     // 11-13
    "```twin", "x", "```", "",                                    // 15-17
    "```dot", "a -> b", "```", "", ": A graph {#fig:g}", "",      // 19-23
    "```dot", "uncaptioned code stays silent", "```", "",         // 25-27
    "```rows {file=missing.csv}", "```", "",                      // 29-30
  ].join("\n"));
  const r = cli("check", note);
  assert.equal(r.status, 1);
  for (const e of [
    ":3: warning: plugin upper: WARN is a warning",
    ":4: error: plugin upper: BAD is not allowed",
    ":7: error: plugin boom: it went boom; the block shows as code",
    ":11: error: plugin old: written for plugin API 0, but this mdplus has API 1; the block shows as code",
    ":15: error: ```twin is claimed by more than one plugin (twin-a, twin-b); the block shows as code",
    ":19: warning: ```dot has a caption but no plugin draws it: mdplus plugin add graphviz",
    ":29: error: plugin rows: cannot read missing.csv; the block shows as code",
  ]) assert.ok(r.stderr.includes(e), `missing: ${e}\n${r.stderr}`);
  assert.match(r.stderr, /1 file checked: 5 errors, 2 warnings/);
  const page = cli("render", note, "-o", "-").stdout;
  assert.match(page, /<div class="draw-error">plugin boom: it went boom<\/div>\n<pre><code class="language-boom">x/);
  assert.match(page, /<div class="draw-error">plugin upper: BAD is not allowed<\/div>/);
});

test("plugins: a setting switches one off; switching off one twin settles the claim", async () => {
  const off = await draw("```upper\nx\n```\n", "", { set: ["plugins.upper=false"] });
  assert.match(off.html, /<pre><code class="language-upper">x/);
  const one = await draw("```twin\nx\n```\n", "", { set: ["plugins.twin-a=false"] });
  assert.match(one.html, /twin b/);
  assert.deepEqual(one.diags, []);
  const bad = await draw("x\n", "", { set: ["plugins.upper=maybe"] });
  assert.ok(bad.diags.some((d) => d.message === 'plugins.upper must be true or false, not "maybe"'));
});

test("plugins: a block in an included file is drawn, its errors reported in that file", async (t) => {
  const dir = tmp(t), main = path.join(dir, "main.md"), part = path.join(dir, "part.md");
  fs.writeFileSync(part, "# Part\n\n```upper\nBAD\n```\n");
  fs.writeFileSync(main, "# Main\n\n[Part](part.md){.include}\n");
  const r = await draw(fs.readFileSync(main, "utf8"), main);
  assert.deepEqual(r.diags.map((d) => [path.basename(d.file), d.line, d.message]), [["part.md", 4, "plugin upper: BAD is not allowed"]]);
});

test("plugins: a file a plugin reads is a dependency, and a change to it redraws the block", async (t) => {
  const dir = tmp(t), note = path.join(dir, "n.md"), data = path.join(dir, "d.csv");
  const src = "```rows {file=d.csv}\n```\n";
  fs.writeFileSync(data, "a,b\n1,2\n");
  const one = await draw(src, note);
  assert.ok(one.deps.includes(data));
  assert.match(one.html, /<td>1<\/td>/);
  fs.writeFileSync(data, "a,b\n3,4\n");
  fs.utimesSync(data, new Date(), new Date(Date.now() + 5000));
  assert.match((await draw(src, note)).html, /<td>3<\/td>/);
});

test("plugins: a plugin not loaded before render() shows its block as code, with a warning", () => {
  const r = render("```slow\nabc\n```\n", "", { images: "link" });
  assert.match(rootOf(r.html), /<pre><code class="language-slow">/);
  assert.match(r.diags[0].message, /plugin slow was not loaded before rendering/);
});

test("plugins: comments on a drawn figure go at the end of its caption line", async () => {
  const r = await draw("```upper\nx\n```\n\n: Shout {#fig:s} {>>@awni: Bigger?<<}\n", "", { sourceMap: true });
  assert.deepEqual(r.threads.map((t) => [t.line, t.anchor, t.comments[0].text]), [[5, "Figure 1 (Shout)", "Bigger?"]]);
  assert.match(r.html, /<figure class="figure cm-on" id="fig:s" data-lb="4,5"/);
  // The page's Comment button on the figure, and on a code listing.
  for (const lang of ["upper", "python"]) {
    const src = `\`\`\`${lang}\nx\n\`\`\`\n\n: Shout {#fig:s}\n`;
    const e = applyEdit(src, [], { op: "add", l: [4, 5], pieces: null, text: "Hi", block: "fig" }, "awni");
    assert.equal(e.src, src.replace("{#fig:s}", "{#fig:s} {>>@awni: Hi<<}"));
  }
});

test("page: raw HTML in a note cannot end the part that live updates swap", () => {
  const raw = "<div><main>x</main>\n</div>\n<!--/mdplus-root-->\n<script></script>";
  assert.match(rootOf(render(`One.\n\n${raw}\n\nLast.\n`, "").html), /<p>Last\.<\/p>\n<\/main>\n$/);
});

test("plugins: fence attributes and SVG id prefixes", () => {
  assert.deepEqual(parseFenceInfo('csv {file=a.csv title="Two words" .wide}'), { lang: "csv", attrs: { file: "a.csv", title: "Two words" }, classes: ["wide"] });
  assert.deepEqual(parseFenceInfo("Python"), { lang: "python", attrs: {}, classes: [] });
  assert.equal(
    prefixIds('<svg><g id="a"/><use href="#a"/><use xlink:href="#a"/><rect fill="url(#a)"/><use href="#b"/></svg>', "d3-"),
    '<svg><g id="d3-a"/><use href="#d3-a"/><use xlink:href="#d3-a"/><rect fill="url(#d3-a)"/><use href="#b"/></svg>');
});

test("plugins: blocks inside callouts and lists load their plugin too", (t) => {
  const dir = tmp(t), note = path.join(dir, "n.md");
  fs.writeFileSync(note, "> [!note]\n> ```slow\n> abc\n> ```\n\n- item\n\n  ```slow\n  abcd\n  ```\n");
  const r = cli("render", note, "-o", "-");   // a fresh process: nothing loaded yet
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<p class="slow">3 characters<\/p>/);
  assert.match(r.stdout, /<p class="slow">4 characters<\/p>/);
});

test("plugins: a browser plugin's script is inlined, escaped and in its own element, only on pages that use it", async (t) => {
  const glow = await draw("```glow\na < b\n```\n");
  const plain = await draw("```upper\nx\n```\n");
  const own = glow.html.match(/<script>\n\/\/ Marks each glow[\s\S]*?\n<\/script>\n<\/body>/)?.[0];
  assert.ok(own, "its own <script> at the end of the body");
  assert.ok(own.includes('var tag = "<\\/script>";'), "</script inside it is escaped");
  assert.match(rootOf(glow.html), /<pre class="glow">a &lt; b\n<\/pre><\/div>\n<\/main>\n$/);
  assert.doesNotMatch(plain.html, /Marks each glow/);
  assert.notEqual(glow.styleKey, plain.styleKey, "the style key changes with the page's plugin scripts");
  // Its check() runs only for mdplus check.
  assert.deepEqual(glow.diags, []);
  const dir = tmp(t), note = path.join(dir, "n.md");
  fs.writeFileSync(note, "```glow\nfine\noops\n```\n");
  assert.ok(cli("check", note).stderr.includes(":3: warning: plugin glow: oops found"));
  fs.writeFileSync(path.join(dir, "d.txt"), "oops\n");   // check() reads files as render() does
  fs.writeFileSync(note, "```glow {file=d.txt}\n```\n");
  assert.ok(cli("check", note).stderr.includes("plugin glow: oops found"));
});

test("plugin command: add a folder (linked), list, draw with it, remove; a plugin with a problem says so", (t) => {
  const home = tmp(t), env = { ...process.env, XDG_CONFIG_HOME: home };
  const run = (...args) => spawnSync(process.execPath, [path.join(root, "dist/cli.js"), ...args], { cwd: root, encoding: "utf8", env });
  assert.match(run("plugin", "list").stderr, /no plugins installed/);
  const add = run("plugin", "add", "./test/fixtures/plugins/upper");
  assert.equal(add.status, 0, add.stderr);
  assert.match(add.stderr, /added upper {2}```upper\n/);
  assert.ok(fs.lstatSync(path.join(home, "mdplus/plugins/node_modules/mdplus-plugin-upper")).isSymbolicLink(), "a folder is linked");
  assert.equal(run("plugin", "list").stdout, "upper  ```upper\n");
  const note = path.join(home, "n.md");
  fs.writeFileSync(note, "```upper\nhi\n```\n");
  assert.match(run("render", note, "-o", "-").stdout, /<div class="drawn drawn-upper"><svg/);
  // The guide is the README of the installed package: here none, then one, read from the linked folder.
  assert.match(run("plugin", "guide").stdout, /^=== upper {2}```upper ===\n\n\(no README; its code is in .*mdplus-plugin-upper\)\n/);
  const own = path.join(home, "own");
  fs.cpSync(path.join(root, "plugins/template"), own, { recursive: true });
  assert.equal(run("plugin", "add", own).status, 0);
  fs.rmSync(path.join(own, "README.md"));
  fs.writeFileSync(path.join(own, "readme.md"), "# Shout\n\nOnly louder.\n");
  assert.match(run("plugin", "guide", "shout").stdout, /^=== shout [\d.]+ {2}```shout ===\n\n# Shout\n\nOnly louder\.\n\n$/);
  assert.match(run("plugin", "guide").stdout, /=== upper [^]*Only louder|Only louder[^]*=== upper /);
  const none = run("plugin", "guide", "nope");
  assert.equal(none.status, 2);
  assert.match(none.stderr, /no installed plugin is called nope/);
  assert.equal(run("plugin", "remove", "shout").status, 0);
  const old = run("plugin", "add", "./test/fixtures/plugins/old");
  assert.equal(old.status, 1);
  assert.match(old.stderr, /added old {2}```old {2}problem: written for plugin API 0/);
  assert.equal(run("plugin", "remove", "upper").status, 0);
  assert.equal(run("plugin", "remove", "old").status, 0);
  assert.match(run("plugin", "list").stderr, /no plugins installed/);
  assert.match(run("plugin", "remove", "upper").stderr, /no installed plugin is called upper/);
  assert.match(run("plugin", "add", "./README.md").stderr, /is not a plugin folder/);
  // A folder without ./ is that folder, never the GitHub repository npm would take a/b for.
  assert.match(run("plugin", "add", "no/such").stderr, /no\/such is not a plugin folder/);
  assert.match(run("plugin", "add", "test/fixtures/plugins/upper").stderr, /added upper/);
  // What installs but is no plugin is reported, and can be removed again.
  const not = path.join(home, "not"); fs.mkdirSync(not);
  fs.writeFileSync(path.join(not, "package.json"), '{ "name": "not-one", "version": "1.0.0" }');
  assert.match(run("plugin", "add", not).stderr, /problem: plugin not-one: its package\.json has no "mdplus" field/);
  assert.equal(run("plugin", "remove", "not-one").status, 0);
  assert.equal(run("plugin", "list").stdout, "upper  ```upper\n");
});
