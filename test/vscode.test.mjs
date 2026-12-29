// The VS Code extension, called the way VS Code 1.143 calls it: extendMarkdownIt on the preview's
// markdown-it instance (which may already carry the built-in math plugin), md.parse with
// env.currentDocument unset, then the renderer with a different env (VS Code caches tokens).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import MarkdownIt from "markdown-it";

// A stub of the vscode API: the open documents and the active editor; for the preview panel, the
// events it listens to, the webview panel it creates (kept in `panel`) and the edits it applies.
const open = [];
const commands = new Map(), customEditors = new Map(), settings = {};
let editor, panel;
const created = [];   // the panels made and not disposed of by the test: openFolder does it after the test
const listeners = { change: [], ranges: [], selection: [], config: [], close: [] }, applied = [], revealed = [], revealedIn = [], informed = [], ran = [];
const on = (list) => (fn) => { list.push(fn); return { dispose() { list.splice(list.indexOf(fn), 1); } }; };
const vscode = {
  workspace: {
    get textDocuments() { return open; },
    // The mdplus settings, as the user settings (an update fires the change listeners).
    getConfiguration: () => ({
      get: (k) => settings[k], inspect: (k) => ({ globalValue: settings[k] }),
      async update(k, v, target) {
        assert.equal(target, vscode.ConfigurationTarget.Global);
        if (v === undefined) delete settings[k]; else settings[k] = v;
        for (const fn of listeners.config) fn({ affectsConfiguration: (s) => s === `mdplus.${k}` });
      },
    }),
    onDidChangeTextDocument: on(listeners.change), onDidChangeConfiguration: on(listeners.config), onDidCloseTextDocument: on(listeners.close),
    openTextDocument: async (uri) => open.find((d) => d.uri.toString() === uri.toString()),
    applyEdit: async (e) => { applied.push(e); return true; },
  },
  window: {
    get activeTextEditor() { return editor; }, visibleTextEditors: [], tabGroups: { all: [] }, activeColorTheme: { kind: 2 },
    onDidChangeTextEditorVisibleRanges: on(listeners.ranges), onDidChangeTextEditorSelection: on(listeners.selection),
    setStatusBarMessage() {}, showInformationMessage: (m) => { informed.push(m); }, showTextDocument: (uri, o) => { revealed.push(o.selection.args[0]); revealedIn.push(o.viewColumn); },
    createWebviewPanel: (_type, title, show, options) => { created.push(panel = makePanel(title, options, show)); return panel; },
    registerCustomEditorProvider: (type, provider, options) => { customEditors.set(type, { provider, options }); return { dispose() {} }; },
  },
  commands: { registerCommand: (id, fn) => { commands.set(id, fn); return { dispose() {} }; }, executeCommand: async (...args) => { ran.push(args); } },
  SnippetString: class { constructor(value) { this.value = value; } },
  Uri: { file: (p) => ({ scheme: "file", fsPath: p, path: p, toString: () => `file://${p}` }) },
  Range: class { constructor(...args) { this.args = args; } },
  WorkspaceEdit: class { edits = []; replace(uri, range, text) { this.edits.push({ uri, range, text }); } },
  ViewColumn: { Active: -1, One: 1, Beside: -2 }, ConfigurationTarget: { Global: 1, Workspace: 2 }, ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3 }, TextEditorRevealType: { AtTop: 3 },
};
// The column asked for: Active is 1 here and Beside 2.
const columnOf = (c) => (c === vscode.ViewColumn.Beside ? 2 : Math.max(1, c));
function makePanel(title, options, show = { viewColumn: 1 }) {
  const webview = { options, html: "", cspSource: "vscode-res:", posted: [], postMessage(m) { this.posted.push(m); }, onDidReceiveMessage(fn) { this.receive = fn; }, asWebviewUri: (u) => `vscode-res:${u.fsPath}` };
  return { title, webview, active: false, viewColumn: columnOf(show.viewColumn), keptFocus: show.preserveFocus, reveals: 0, reveal(c, keep) { this.reveals++; if (c) this.viewColumn = columnOf(c); this.keptFocus = keep; }, onDidChangeViewState: () => ({ dispose() {} }), onDidDispose(fn) { this.dispose = () => { if (this.gone) return; this.gone = true; webview.postMessage = () => { throw new Error("Webview is disposed"); }; fn(); }; } };
}
const load = Module._load;
Module._load = function (request, ...rest) { return request === "vscode" ? vscode : load.call(this, request, ...rest); };
const require = createRequire(import.meta.url);
const ext = require("../vscode/dist/extension.js");

const tour = path.join(import.meta.dirname, "fixtures/tour/tour.md");
const tourText = fs.readFileSync(tour, "utf8");
open.push({ languageId: "markdown", uri: { fsPath: tour }, getText: () => tourText });

// What VS Code's built-in math extension registers (same rule and token names as KaTeX plugins).
function builtinMath(md) {
  md.block.ruler.after("blockquote", "math_block", (state, start, _end, silent) => {
    if (state.src.slice(state.bMarks[start] + state.tShift[start], state.bMarks[start] + state.tShift[start] + 2) !== "$$") return false;
    if (silent) return true;
    let line = start + 1;
    while (line < state.lineMax && !state.src.slice(state.bMarks[line], state.eMarks[line]).includes("$$")) line++;
    state.push("math_block", "math", 0).content = "BUILTIN";
    state.line = line + 1;
    return true;
  });
  md.renderer.rules.math_block = () => "<p>BUILTIN</p>";
  // VS Code's front matter (a block rule before fence, shown as a table) and the MyST
  // extension's rule that turns that token into a YAML code block.
  md.block.ruler.before("fence", "front_matter", (state, start, end, silent) => {
    if (start !== 0 || state.src.slice(0, 3) !== "---") return false;
    let line = 1;
    while (line < end && state.src.slice(state.bMarks[line], state.eMarks[line]).trim() !== "---") line++;
    if (silent) return true;
    state.push("front_matter", "", 0).meta = state.src.slice(state.bMarks[1], state.bMarks[line]);
    state.line = line + 1;
    return true;
  });
  md.renderer.rules.front_matter = () => "<table>FRONTMATTER</table>";
  // The Obsidian alerts extension: takes over > [!type] blockquotes.
  md.block.ruler.before("blockquote", "admonition_from_blockquote", (state, start, _end, silent) => {
    if (!state.src.slice(state.bMarks[start] + state.tShift[start]).startsWith("> [!")) return false;
    if (silent) return true;
    state.push("html_block", "", 0).content = "<div>ADMONITION</div>\n";
    state.line = start + 1;
    return true;
  });
  md.core.ruler.after("block", "convert_front_matter", (state) => {
    if (state.tokens[0]?.type === "front_matter") {
      const t = new state.Token("fence", "code", 0);
      t.info = "yaml"; t.content = state.tokens[0].meta; state.tokens[0] = t;
    }
  });
  return md;
}

function preview(text) {
  const md = ext.activate().extendMarkdownIt(builtinMath(new MarkdownIt({ html: true })));
  const tokens = md.parse(text, { currentDocument: undefined });
  return md.renderer.render(tokens, md.options, { currentDocument: { fsPath: tour } });
}

test("vscode: the note's config is found from the open document, macros and citations work", () => {
  const html = preview(tourText);
  assert.doesNotMatch(html, /katex-error/);
  assert.match(html, /<a class="ref" href="#thm:chebyshev" data-tip>Theorem 2\.1<\/a>/);
  assert.match(html, /class="callout callout-decision"/);
  assert.match(html, /<section class="references">/);
  assert.doesNotMatch(html, /title: A tour/);
});

test("vscode: the built-in preview shows an include line as a plain link", () => {
  const html = preview("Before.\n\n[The setting](s/setting.md){.include}\n");
  assert.match(html, /<p data-l="2,3"><a href="s\/setting\.md">The setting<\/a><\/p>/);
});

test("vscode: equations are numbered by mdplus, not taken by the built-in math plugin", () => {
  const html = preview(tourText);
  assert.doesNotMatch(html, /BUILTIN|ADMONITION/);
  assert.match(html, /<div class="math-display numbered" id="eq:kl" data-l="\d+,\d+"><div class="math-body">/);
  assert.match(html, /\(1\.1\)/);
});

test("vscode: a document without a config still renders", () => {
  const md = ext.activate().extendMarkdownIt(new MarkdownIt());
  const html = md.render("# Title\n\n$x^2$ and @thm:a\n\n::: theorem {#thm:a}\nT.\n:::\n", { currentDocument: { fsPath: "/tmp/none/x.md" } });
  assert.match(html, /<h1[^>]*>Title<\/h1>/); // the title stays a heading in the preview
  assert.match(html, /Theorem 1/);
});

test("vscode: front matter is hidden and its title becomes the title block", () => {
  const html = preview(tourText);
  assert.match(html, /^<div class="mdplus-layout">\n<header class="title-block">\n<h1 class="title">A tour of mdplus<\/h1>\n<p class="subtitle">Every v1 feature on one page<\/p>\n<p class="byline">Ada Lovelace, Alan Turing · 2026-11-24<\/p>/);
  assert.doesNotMatch(html, /subtitle: Every|FRONTMATTER|language-yaml/);
});

test("vscode: with toc on, the page layout: title, ToC sidebar, then the text", () => {
  const html = preview(tourText);
  assert.match(html, /<\/header>\n<nav class="toc"[^]*<\/nav>\n<div class="mdplus-main">\n/);
  assert.match(html, /<a href="#sec:sub"><span class="sec-num">2.1<\/span>A subsection<\/a>/);
  assert.match(html, /<\/div>\n<\/div>\n$/);
  assert.doesNotMatch(html, /toc-show|toc-box|toc-keep/);   // it does not fold there
  const off = preview("---\ntoc: false\n---\n## A\n");
  assert.doesNotMatch(off, /mdplus-layout|class="toc"/);
});

test("vscode: a contents entry has no comments or links; the heading keeps them", () => {
  const html = preview("---\ntoc: true\n---\n## One{>>see [b](b.md) for more<<}\n\n## Two [b](b.md) end\n");
  assert.match(html, /<ol>\n<li class="toc-l0"><a href="#one">One<\/a><\/li>\n<li class="toc-l0"><a href="#two-b-end">Two b end<\/a><\/li>\n<\/ol>/);
  assert.match(html, /<h2 id="one"[^>]*>One<mark class="cm cm-point"[^>]*><\/mark><span class="cm-thread"/);
});

test("vscode: inline titles and citation affixes do not go through a wrapped renderer.render", () => {
  // VS Code's built-in Mermaid plugin prefixes every renderer.render() with a config <span> and a
  // newline; md.renderInline goes through it, which showed as a space after "(".
  const md = ext.activate().extendMarkdownIt(new MarkdownIt({ html: true }));
  const render = md.renderer.render;
  md.renderer.render = function (...a) { return `<span id="mermaid-config"></span>\n\t\t${render.apply(this, a)}`; };
  const html = md.renderer.render(md.parse(tourText, { currentDocument: undefined }), md.options, { currentDocument: { fsPath: tour } });
  assert.match(html, /<span class="env-title">\(Chebyshev's inequality\)<\/span>/);
  assert.match(html, /\(see <a class="cite"/);
  assert.equal(html.match(/mermaid-config/g).length, 1);
});

test("vscode: comments render as a highlight with the thread after the block", () => {
  const md = new MarkdownIt({ html: true });
  ext.activate().extendMarkdownIt(md);
  const html = md.render("A {==claim==}{>>@awni: Source?<<}{>>@claude: Added.<<} here.\n", { currentDocument: { fsPath: "/tmp/none/x.md" } });
  assert.match(html, /<mark class="cm" data-a="1" data-t="0">claim<\/mark>/);
  assert.match(html, /<p data-l="0,1">/, "source lines, for comments made from a preview");
  assert.match(html, /<\/p>\n<div class="cm-below"><span class="cm-thread" data-a="1" data-t="0"><span class="cm-c" data-a="1" data-src="Source\?"><b class="cm-by">awni<\/b>Source\?<\/span><span class="cm-c" data-a="2" data-src="Added\."><b class="cm-by">claude<\/b>Added\.<\/span><\/span><\/div>/);
});

test("vscode: Add comment wraps the selection, or inserts a comment at the cursor", () => {
  const subscriptions = [];
  ext.activate({ subscriptions });
  assert.equal(subscriptions.length >= 1, true);
  const run = (text, line = 0, selected = text) => {
    const calls = [];
    editor = {
      selection: { start: { line }, end: "END" }, insertSnippet: (s, at) => calls.push([s.value, at]),
      document: { getText: (sel) => (sel ? selected : text), lineAt: (n) => ({ range: { end: `END OF LINE ${n}` } }) },
    };
    commands.get("mdplus.addComment")();
    return calls[0];
  };
  settings.author = "awni";
  assert.deepEqual(run("costs $5 {now}"), ["{==costs \\$5 {now\\}==}{>>@awni: $0<<}", undefined]);
  assert.deepEqual(run(""), ["{>>@awni: $0<<}", "END"]);
  assert.deepEqual(run("one\n\ntwo"), ["{>>@awni: $0<<}", "END"], "a highlight cannot span paragraphs");
  // In a display, or on a ::: line: a thread on the whole block, on the line that holds its threads.
  const note = "Text.\n\n$$\nx^2\n$$ {#eq:a}\n\n::: theorem (T)\nBody.\n:::\n";
  assert.deepEqual(run(note, 3), [" {>>@awni: $0<<}", "END OF LINE 4"]);
  assert.deepEqual(run(note, 2), [" {>>@awni: $0<<}", "END OF LINE 4"]);
  assert.deepEqual(run(note, 6), [" {>>@awni: $0<<}", "END OF LINE 6"]);
  assert.deepEqual(run(note, 7), ["{>>@awni: $0<<}", "END"], "in a block's text, a comment as before");
  // On a figure's image line or a table's caption, with nothing selected: a thread on the whole of it.
  const figs = "![Cap](a.png){#fig:a}\n\n| a |\n|---|\n| 1 |\n\n: Results\nmore {#tab:t}\n";
  assert.deepEqual(run(figs, 0, ""), [" {>>@awni: $0<<}", "END OF LINE 0"]);
  assert.deepEqual(run(figs, 6, ""), [" {>>@awni: $0<<}", "END OF LINE 7"]);
  assert.deepEqual(run(figs, 4, ""), ["{>>@awni: $0<<}", "END"], "in a cell, a comment as before");
  assert.deepEqual(run(figs, 0, "Cap"), ["{==Cap==}{>>@awni: $0<<}", undefined], "a selection in a caption is highlighted");
  settings.author = "";
  assert.match(run("")[0], /^\{>>@[\w.-]+: \$0<<\}$/, "falls back to the user name");
  editor = undefined;
});

test("vscode: Suggest change wraps the selection with the new half to type over, or inserts at the cursor", () => {
  ext.activate({ subscriptions: [] });
  const run = (text, line = 0, selected = text, character = 0) => {
    const calls = [];
    informed.length = 0;
    editor = {
      selection: { start: { line, character }, end: "END" }, insertSnippet: (s, at) => calls.push([s.value, at]),
      document: { getText: (sel) => (sel ? selected : text), lineAt: (n) => ({ range: { end: `END OF LINE ${n}` } }) },
    };
    commands.get("mdplus.suggestChange")();
    return calls[0] ?? informed[0];
  };
  settings.author = "awni";
  assert.deepEqual(run("costs $5 {now}"), ["{~~costs \\$5 {now\\}~>${1:costs \\$5 {now\\}}~~}{>>@awni: $2<<}", undefined]);
  assert.deepEqual(run("Text here.", 0, ""), ["{++$1++}{>>@awni: $2<<}", "END"]);
  assert.match(run("one\n\ntwo"), /stays within one paragraph/);
  assert.match(run("a {==b==}{>>@c: d<<}"), /overlaps a comment or a suggestion/);
  assert.match(run("A {++new\ntext++} here.", 1, "text"), /overlaps a comment or a suggestion/, "inside a mark");
  assert.deepEqual(run("A {++new++} and text.", 0, "text", 16)[1], undefined, "after a closed mark");
  assert.match(run("Text.\n\n$$\nx^2\n$$\n", 3, "x^2"), /takes comments, not suggestions/);
  editor = undefined;
});

// The preview panel, opened on a stub document; its edits are applied the way VS Code would.
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const revOf = (text) => createHash("sha1").update(text).digest("hex").slice(0, 12);
async function openPanel(t, text, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-panel-"));
  fs.writeFileSync(path.join(dir, "fig.png"), "png");
  for (const [f, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), content);
  const doc = {
    languageId: "markdown", uri: vscode.Uri.file(path.join(dir, "note.md")), text, isDirty: true,
    getText() { return this.text; }, positionAt: (offset) => offset, get lineCount() { return this.text.split("\n").length; },
  };
  open.push(doc);
  editor = { document: doc };
  commands.get("mdplus.openPreview")();
  editor = undefined;
  const view = panel, web = view.webview;
  t.after(() => { view.dispose(); open.pop(); fs.rmSync(dir, { recursive: true, force: true }); });
  // Typing: the document changes and the panel hears of it.
  const type = async (next) => { doc.text = next; for (const fn of listeners.change) fn({ document: doc, contentChanges: [{}] }); await wait(120); return web.posted.at(-1); };
  // An edit message from the page; the WorkspaceEdit it leads to can then be applied to the document.
  const send = async (id, edit) => {
    const before = applied.length;
    await web.receive({ type: "edit", id, edit });
    const change = applied[before]?.edits[0];
    return { change, done: web.posted.at(-1), apply: () => { const [a, b] = change.range.args; return type(doc.text.slice(0, a) + change.text + doc.text.slice(b)); } };
  };
  return { dir, doc, view, web, type, send };
}

test("panel: the full page under a content security policy; scripts run only with its nonce", async (t) => {
  const { dir, doc, view, web } = await openPanel(t, "---\ntitle: Note\n---\nA first sentence here.\n\n![Fig](fig.png)\n\n<script>alert(1)</script>\n");
  assert.equal(view.title, "Preview note.md");
  const nonce = /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; [^"]*script-src 'nonce-([0-9a-f]{32})'">/.exec(web.html)?.[1];
  assert.ok(nonce, "a policy with a nonce");
  const scripts = web.html.match(/<script\b[^>]*>/g);
  assert.equal(scripts.filter((s) => s === `<script nonce="${nonce}">`).length, 1, "the page's script tag carries it");
  assert.deepEqual(scripts.filter((s) => !s.includes("nonce")), ["<script>"], "a script in the note does not");
  assert.match(web.html, /<html lang="en" data-theme="dark">/, "VS Code's theme");
  assert.match(web.html, /<header class="title-block">\n<div class="crumb-row">\n<nav class="crumbs" [^>]*data-file="note.md">.*?<\/nav>\n<div class="crumb-acts"><button class="goto".*?<button class="theme-toggle".*?<\/div>\n<\/div>\n<h1 class="title">Note<\/h1>/s);
  assert.match(web.html, /<p data-l="3,4">A first sentence here\.<\/p>/);
  assert.ok(web.html.includes(`src="vscode-res:${path.join(dir, "fig.png")}"`), "local images go through the webview");
  assert.deepEqual(web.options.localResourceRoots.map((u) => u.fsPath), [dir]);
  assert.ok(web.html.includes(`window.__mdplusEdit = {"rev":"${revOf(doc.text)}",`) && web.html.includes("acquireVsCodeApi()"));
  // The same document again: the panel is shown, not opened twice.
  editor = { document: doc };
  commands.get("mdplus.openPreview")();
  editor = undefined;
  assert.equal(panel, view);
  assert.equal(view.reveals, 1);
});

test("panel: Open preview puts the note's panel over the editor, at the editor's line; to the side moves it back", async (t) => {
  const { doc, view, web } = await openPanel(t, "One.\n\nTwo.\n\nThree.\n");
  const run = (id, line = 0) => { editor = { document: doc, viewColumn: 1, visibleRanges: [{ start: { line } }] }; commands.get(id)(); editor = undefined; };
  assert.deepEqual([view.viewColumn, view.keptFocus], [2, true], "to the side");
  run("mdplus.openPreviewHere", 2);
  assert.deepEqual([panel, view.viewColumn, view.keptFocus, web.posted.at(-1)], [view, 1, false, { type: "scroll", line: 2 }], "the same panel");
  run("mdplus.openPreview");
  assert.deepEqual([panel, view.viewColumn, view.keptFocus], [view, 2, true]);
  // A new one: no editor shows the note once it is covered, so the page starts where the editor was.
  view.dispose();
  run("mdplus.openPreviewHere", 4);
  const made = panel;
  t.after(() => made.dispose());
  assert.ok(made !== view);
  assert.deepEqual([made.viewColumn, !!made.keptFocus], [1, false]);
  made.webview.receive({ type: "ready" });
  assert.deepEqual(made.webview.posted, [{ type: "scroll", line: 4 }]);
  made.webview.receive({ type: "ready" });
  assert.equal(made.webview.posted.length, 1, "only the first time");
});

test("panel: a change of the document posts the new content and rev; the listeners go with the panel", async (t) => {
  const { doc, view, web, type } = await openPanel(t, "One.\n");
  const html = web.html;
  const msg = await type("One.\n\nTwo, *unsaved*.\n");
  assert.deepEqual(Object.keys(msg), ["type", "root", "rev"]);
  assert.equal(msg.type, "update");
  assert.equal(msg.rev, revOf(doc.text));
  assert.equal(msg.root.replace(/<header.*?<\/header>\n/s, ""), '\n<main>\n<p data-l="0,1">One.</p>\n<p data-l="2,3">Two, <em>unsaved</em>.</p>\n</main>\n');
  assert.equal(web.html, html, "the page itself is not loaded again");
  // A new stylesheet (the first math brings KaTeX's) loads the whole page.
  const posted = web.posted.length;
  await type("One $x$.\n");
  assert.equal(web.posted.length, posted);
  assert.match(web.html, /class="katex"/);
  view.dispose();
  assert.deepEqual([listeners.change.length, listeners.ranges.length, listeners.selection.length, listeners.close.length], [0, 0, 0, 0]);
  view.dispose = () => {};
});

test("panel: add, reply and resolve from the page become edits of the document; a stale page is refused", async (t) => {
  settings.author = "tester";
  const { doc, web, send } = await openPanel(t, "A first sentence here.\n");
  const rev0 = revOf(doc.text);
  let r = await send(1, { op: "add", rev: rev0, l: [0, 1], pieces: [{ t: "first sentence" }], text: "Sharper?" });
  assert.deepEqual(r.done, { type: "done", id: 1, result: { ok: true, exact: true } });
  assert.deepEqual([r.change.uri, r.change.range.args, r.change.text], [doc.uri, [2, 16], "{==first sentence==}{>>@tester: Sharper?<<}"], "one replacement, of the changed part only");
  await r.apply();
  assert.equal(doc.text, "A {==first sentence==}{>>@tester: Sharper?<<} here.\n");
  assert.match(web.html, /<span class="cm-thread" data-a="\d" data-t="0">/, "the page's first comment brings the comment styles, so the page is loaded anew");

  r = await send(2, { op: "resolve", rev: rev0, thread: 0 });
  assert.deepEqual([r.change, r.done.id, r.done.result.error], [undefined, 2, "The note changed since this page was drawn. Try again."], "the page is older than the document");

  r = await send(3, { op: "reply", rev: revOf(doc.text), thread: 0, text: "Yes." });
  assert.deepEqual([r.done, r.change.range.args, r.change.text], [{ type: "done", id: 3, result: { ok: true, exact: true } }, [45, 45], "{>>@tester: Yes.<<}"]);
  let msg = await r.apply();
  assert.match(msg.root, /<b class="cm-by">tester<\/b>Yes\./);
  assert.equal(doc.text, "A {==first sentence==}{>>@tester: Sharper?<<}{>>@tester: Yes.<<} here.\n");

  // Typed since the page was drawn, and not yet shown: refused as well.
  doc.text += "\nMore.\n";
  assert.match((await send(4, { op: "resolve", rev: msg.rev, thread: 0 })).done.result.error, /changed since/);
  doc.text = doc.text.slice(0, -7);

  r = await send(5, { op: "resolve", rev: msg.rev, thread: 0 });
  assert.deepEqual(r.done, { type: "done", id: 5, result: { ok: true, exact: true } });
  await r.apply();
  assert.equal(doc.text, "A first sentence here.\n");

  // Suggest: the selection's source (no edit of the document), then the suggestion.
  const sel = { l: [0, 1], pieces: [{ t: "first" }], frac: 0 };
  r = await send(6, { op: "source", rev: revOf(doc.text), ...sel });
  assert.deepEqual([r.change, r.done.result], [undefined, { ok: true, text: "first" }]);
  r = await send(7, { op: "suggest", rev: revOf(doc.text), ...sel, old: "first", text: "second", why: "" });
  assert.deepEqual([r.done.result, r.change.text], [{ ok: true, exact: true }, "{~~first~>second~~}{>>@tester:<<}"]);
  await r.apply();
  assert.equal(doc.text, "A {~~first~>second~~}{>>@tester:<<} sentence here.\n");
  assert.match((await send(6, { op: "reply", rev: revOf(doc.text), thread: 3, text: "x" })).done.result.error, /no such thread/);
  settings.author = "";
});

test("panel: the editor's scroll position goes to the page, and the page's to the editor without an echo", async (t) => {
  const { doc, web } = await openPanel(t, "One.\n\nTwo.\n\nThree.\n");
  const scrolled = (line) => { for (const fn of listeners.ranges) fn({ textEditor: { document: doc }, visibleRanges: [{ start: { line } }] }); return web.posted.at(-1); };
  assert.deepEqual(scrolled(2), { type: "scroll", line: 2 });
  for (const fn of listeners.selection) fn({ textEditor: { document: doc }, selections: [{ active: { line: 4 } }] });
  assert.deepEqual(web.posted.at(-1), { type: "reveal", line: 4 });
  for (const fn of listeners.ranges) fn({ textEditor: { document: { uri: vscode.Uri.file("/other.md") } }, visibleRanges: [{ start: { line: 1 } }] });
  assert.deepEqual(web.posted.at(-1), { type: "reveal", line: 4 }, "another document's editor is not followed");
  // A double click also selects a word: with no editor in view it opens none, unless with Cmd or Ctrl.
  const before = revealed.length;
  web.receive({ type: "reveal", line: 2, open: false });
  assert.equal(revealed.length, before);
  web.receive({ type: "reveal", line: 2, open: true });
  assert.deepEqual([revealed.at(-1), revealedIn.at(-1)], [2, 1], "in the column beside the panel's");
  // The editor in view shows that line, and its scrolling there is not sent back.
  vscode.window.visibleTextEditors = [{ document: doc, viewColumn: 3 }];
  t.after(() => { vscode.window.visibleTextEditors = []; });
  web.receive({ type: "reveal", line: 99, open: false });
  assert.equal(revealedIn.at(-1), 3);
  assert.equal(revealed.at(-1), 5, "a line of the document");
  assert.deepEqual(scrolled(3), { type: "reveal", line: 4 });
  await wait(350);
  assert.deepEqual(scrolled(3), { type: "scroll", line: 3 });
});

test("panel: an included file is followed: its unsaved text, edits of its text, and its scrolling", async (t) => {
  settings.author = "tester";
  const { dir, doc, web, send } = await openPanel(t, "Main text.\n\n[Sec](sec.md){.include}\n\nAfter.\n", { "sec.md": "Section text here.\n" });
  assert.match(web.html, /<p data-l="3,4">Section text here\.<\/p>/, "read from disk while no editor has it");
  // Spliced lines: 0 Main text. | 1 | 2 (inserted) | 3 Section text… | 4 | 5 (inserted) | 6 | 7 After.
  const sec = { languageId: "markdown", uri: vscode.Uri.file(path.join(dir, "sec.md")), text: "Section text, unsaved.\n", isDirty: true, getText() { return this.text; }, positionAt: (offset) => offset, get lineCount() { return this.text.split("\n").length; } };
  open.push(sec);
  t.after(() => open.splice(open.indexOf(sec), 1));
  for (const fn of listeners.change) fn({ document: sec, contentChanges: [{}] });
  await wait(120);
  const msg = web.posted.at(-1);
  assert.match(msg.root, /<p data-l="3,4">Section text, unsaved\.<\/p>/, "typing in the section updates the page");
  assert.equal(msg.rev, revOf("Main text.\n\n\nSection text, unsaved.\n\n\n\nAfter.\n"), "the version of the spliced source");

  const r = await send(1, { op: "add", rev: msg.rev, l: [3, 4], pieces: [{ t: "unsaved" }], text: "Why?" });
  assert.deepEqual(r.done.result, { ok: true, exact: true });
  assert.deepEqual([r.change.uri, r.change.range.args, r.change.text], [sec.uri, [14, 21], "{==unsaved==}{>>@tester: Why?<<}"], "an edit of the section's document");
  sec.text = "Section changed.\n";
  assert.match((await send(2, { op: "resolve", rev: msg.rev, thread: 0 })).done.result.error, /changed since/, "a section typed in since is stale too");
  sec.text = "Section text, unsaved.\n";

  // Scrolling: the section's editor scrolls its part of the page, the note's editor the rest.
  await wait(350);
  for (const fn of listeners.ranges) fn({ textEditor: { document: sec }, visibleRanges: [{ start: { line: 0 } }] });
  assert.deepEqual(web.posted.at(-1), { type: "scroll", line: 3 });
  for (const fn of listeners.ranges) fn({ textEditor: { document: doc }, visibleRanges: [{ start: { line: 4 } }] });
  assert.deepEqual(web.posted.at(-1), { type: "scroll", line: 7 });
  // A double click on the section's text, with only the note in view, goes to the nearest line there;
  // with Cmd or Ctrl it opens the section at that line.
  vscode.window.visibleTextEditors = [{ document: doc, viewColumn: 1 }];
  t.after(() => { vscode.window.visibleTextEditors = []; });
  const shown = vscode.window.showTextDocument, went = [];
  vscode.window.showTextDocument = (uri, o) => { went.push([path.basename(uri.fsPath), o.selection.args[0]]); };
  t.after(() => { vscode.window.showTextDocument = shown; });
  web.receive({ type: "reveal", line: 3, open: false });
  web.receive({ type: "reveal", line: 3, open: true });
  assert.deepEqual(went.map(([f]) => f), ["note.md", "sec.md"]);
  assert.equal(went[1][1], 0);
  settings.author = "";
});

test("panel: as a custom editor, the same page in the tab VS Code gives it; one more per tab", async (t) => {
  const { options, provider } = customEditors.get("mdplus.previewEditor");
  assert.deepEqual(options, { webviewOptions: { retainContextWhenHidden: true, enableFindWidget: true } });
  const manifest = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../vscode/package.json"), "utf8")).contributes;
  assert.deepEqual(manifest.customEditors, [{ viewType: "mdplus.previewEditor", displayName: "mdplus Preview", selector: [{ filenamePattern: "*.md" }], priority: "option" }]);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-editor-"));
  const doc = { languageId: "markdown", uri: vscode.Uri.file(path.join(dir, "note.md")), text: "One.\n\nTwo.\n", isDirty: true, getText() { return this.text; }, get lineCount() { return 3; } };
  open.push(doc);
  const tabs = [makePanel("note.md", {}), makePanel("note.md", {})];
  t.after(() => { for (const tab of tabs) tab.dispose(); open.pop(); fs.rmSync(dir, { recursive: true, force: true }); });
  for (const tab of tabs) provider.resolveCustomTextEditor(doc, tab);
  for (const { webview } of tabs) {
    assert.equal(webview.options.enableScripts, true);
    assert.deepEqual(webview.options.localResourceRoots.map((u) => u.fsPath), [dir]);
    assert.match(webview.html, /<meta http-equiv="Content-Security-Policy"/);
    assert.match(webview.html, /<p data-l="0,1">One\.<\/p>/);
  }
  // Both tabs follow the document.
  doc.text = "One.\n\nTwo, changed.\n";
  for (const fn of listeners.change) fn({ document: doc, contentChanges: [{}] });
  await wait(120);
  for (const { webview } of tabs) assert.match(webview.posted.at(-1).root, /Two, changed\./);
  // Cmd or Ctrl and a double click: with no text editor showing the note, it opens beside the page.
  await tabs[0].webview.receive({ type: "reveal", line: 2, open: true });
  assert.equal(revealedIn.at(-1), vscode.ViewColumn.Beside);
  // The command's panel is separate: it still opens for the same document.
  editor = { document: doc };
  commands.get("mdplus.openPreview")();
  editor = undefined;
  assert.equal(panel.title, "Preview note.md");
  panel.dispose();
});

test("panel: zoom in, out and reset step the setting; every page hears of it, and a page drawn anew starts at it", async (t) => {
  const { view, web, type } = await openPanel(t, "One.\n");
  const zoom = async (how) => { await commands.get(`mdplus.${how}`)(); return settings["preview.zoom"]; };
  assert.equal(await zoom("zoomIn"), 1.1);
  assert.deepEqual(web.posted.at(-1), { type: "zoom", zoom: 1.1 });
  assert.equal(await zoom("zoomIn"), 1.25);
  assert.equal(await zoom("zoomOut"), 1.1);
  assert.equal(await zoom("resetZoom"), undefined, "100% is no entry in the settings");
  assert.deepEqual(web.posted.at(-1), { type: "zoom", zoom: 1 });
  assert.equal(await zoom("zoomOut"), 0.9);
  for (let i = 0; i < 6; i++) await zoom("zoomOut");
  assert.equal(settings["preview.zoom"], 0.5, "50% at least");
  // A pinch on the page: the value it reports is kept, rounded and within 50% to 200%.
  await web.receive({ type: "zoom", zoom: 1.3333 });
  assert.equal(settings["preview.zoom"], 1.33);
  await web.receive({ type: "zoom", zoom: 7 });
  assert.equal(settings["preview.zoom"], 2);
  assert.equal(await zoom("zoomIn"), 2, "200% at most");
  // A new stylesheet (the first math brings KaTeX's) loads the whole page: its root has the zoom from the start.
  assert.match(web.html, /<html lang="en" data-theme="dark">/);
  const html = web.html;
  await type("One $x$.\n");
  assert.notEqual(web.html, html, "the page was drawn anew");
  assert.match(web.html, /<html lang="en" data-theme="dark" data-zoom="2" style="font-size: 32px">/);
  await zoom("resetZoom");
  view.dispose();
  assert.equal(listeners.config.length, 0, "the listener goes with the panel");
});

test("panel: the theme starts as VS Code's or the setting; the toggle's choice stays through a full load", async (t) => {
  const { view, web, type } = await openPanel(t, "One.\n");
  assert.match(web.html, /<html lang="en" data-theme="dark">/, "VS Code's theme");
  assert.ok(web.html.includes('window.__mdplusTheme = "vscode";'), "the page follows it");
  assert.ok(web.html.includes('class="theme-toggle"') && !web.html.includes(".theme-toggle { display: none"), "the toggle is shown");
  assert.ok(!web.html.includes('localStorage.getItem("mdplus-theme"'), "no theme stored by other pages");
  // A click on the toggle: a full load (KaTeX's stylesheet) keeps the choice.
  await web.receive({ type: "theme", theme: "light" });
  await type("One $x$.\n");
  assert.match(web.html, /<html lang="en" data-theme="light">/);
  assert.ok(web.html.includes('window.__mdplusTheme = "light";'), "and keeps it");
  // A new setting: the page starts over from it.
  await vscode.workspace.getConfiguration("mdplus").update("preview.theme", "dark", vscode.ConfigurationTarget.Global);
  assert.deepEqual(web.posted.at(-1), { type: "theme", theme: "dark" });
  await type("One $x$, {==a==}{>>hi<<}.\n");            // comments.css: a full load
  assert.match(web.html, /<html lang="en" data-theme="dark">/);
  await vscode.workspace.getConfiguration("mdplus").update("preview.theme", undefined, vscode.ConfigurationTarget.Global);
  assert.deepEqual(web.posted.at(-1), { type: "theme", theme: "vscode" });
  view.dispose();
});

test("panel: the zoom keys work only in the preview, so the window zoom works everywhere else", () => {
  const { keybindings, commands: cmds } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../vscode/package.json"), "utf8")).contributes;
  const zoomKeys = keybindings.filter((k) => /zoom/i.test(k.command));
  assert.deepEqual(new Set(zoomKeys.map((k) => k.command)), new Set(["mdplus.zoomIn", "mdplus.zoomOut", "mdplus.resetZoom"]));
  for (const k of zoomKeys) assert.equal(k.when, "activeCustomEditorId == 'mdplus.previewEditor' || activeWebviewPanelId == 'mdplus.preview'");
  assert.deepEqual(zoomKeys.filter((k) => k.mac === "cmd+=" || k.mac === "cmd+-" || k.mac === "cmd+0").map((k) => k.key), ["ctrl+=", "ctrl+-", "ctrl+0"]);
  assert.ok(cmds.some((c) => c.command === "mdplus.resetZoom"));
});

test("vscode: the built-in preview draws plugins' blocks once loaded, and leaves browser plugins' to VS Code", async () => {
  await ext.pluginsReady();
  const html = preview("```upper\nhi\n```\n\n: Big {#fig:big}\n\n```glow\nx\n```\n");
  assert.match(html, /<figure class="figure" id="fig:big"[^>]*>\n<div class="drawn drawn-upper"><svg/);
  assert.match(html, /<pre><code class="language-glow">x/);
});

test("panel: a plugin's block is drawn, and a browser plugin's script runs with the nonce", async (t) => {
  await ext.pluginsReady();
  const { web } = await openPanel(t, "```glow\nx\n```\n\n```upper\nhi\n```\n");
  const nonce = /script-src 'nonce-([0-9a-f]{32})'/.exec(web.html)[1];
  assert.equal(web.html.match(new RegExp(`<script nonce="${nonce}">`, "g")).length, 2, "the page's scripts, then the plugin's");
  assert.match(web.html, new RegExp(`<script nonce="${nonce}">\\n// Marks each glow`));
  assert.match(web.html, /<div class="drawn drawn-upper"><svg/);
});

// ---------- moving between notes ----------

// A folder of notes on disk, and the panel that "mdplus: Open notes" shows for it. None is open in an editor.
const NOTES = { "a.md": "# A\n\n[b](sub/b.md#sec:two) [here](#x) [data](data.csv) [gone](gone.md) [up](./)\n", "sub/b.md": "# B\n\nSome text.\n\n## Two {#sec:two}\n\nEnd.\n", "sub/c.md": "# C{>>hm<<}\n", "data.csv": "1\n" };
async function openFolder(t, files = NOTES, sub = "") {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-notes-")));
  fs.mkdirSync(path.join(dir, ".git"));
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); }
  const at = (f) => path.join(dir, f), last = () => panel;
  t.after(() => { for (const p of created.splice(0)) p.dispose(); fs.rmSync(dir, { recursive: true, force: true }); });
  ran.length = 0;
  commands.get("mdplus.openNotes")(vscode.Uri.file(at(sub)));
  const view = last();
  await until(() => view.webview.html);
  return { dir, at, view, web: view.webview, last };
}
async function until(ok, ms = 4000) { for (const end = Date.now() + ms; Date.now() < end; await wait(20)) if (ok()) return true; return false; }
const pageOf = (web) => JSON.parse(/window\.__mdplusPage = (\{.*?\});/.exec(web.html)[1]);
const heading = (web) => /<h1 class="title">(.*?)(?:<mark.*)?<\/h1>/.exec(web.html)?.[1];   // without a comment

// The same with the preview of a note beside the list, as a click in the list opens it.
async function openNote(t, f, files) {
  const o = await openFolder(t, files);
  await o.web.receive({ type: "open", href: o.at(f) });
  const note = o.last();
  assert.notEqual(note, o.view);
  return { ...o, note, page: note.webview };
}
const marked = (view) => view.webview.posted.findLast((m) => m.type === "beside")?.href;

test("panel: a folder's landing page; a click on a note opens it beside the list, in one preview with a way back", async (t) => {
  const { dir, at, view, web, last } = await openFolder(t);
  assert.equal(view.title, `Notes ${path.basename(dir)}`);
  assert.match(web.html, /class="n-list"/);
  assert.match(web.html, /3 notes · 1 open thread</);
  assert.doesNotMatch(web.html, /__mdplusEdit = /, "no comments on a landing page");
  assert.ok(web.html.includes(`href="${at("a.md")}"`) && web.html.includes(`href="${at("sub")}/"`));
  assert.equal(listeners.change.length, 0);

  const shownBefore = web.html;
  await web.receive({ type: "open", href: at("a.md"), y: 120, page: pageOf(web).id });
  const note = last(), page = note.webview;
  assert.deepEqual([note.title, heading(page), note.viewColumn, note.keptFocus], ["Preview a.md", "A", 2, true]);
  assert.ok(web.html === shownBefore && view.viewColumn === 1, "the list stays");
  assert.match(page.html, new RegExp(`<nav class="crumbs"[^>]*data-file="a.md"><a href="${dir}/">`));
  assert.equal(listeners.change.length, 1);
  assert.equal(marked(view), at("a.md"));

  // The next note takes the same preview, at its label; so does a link in the note. The list's mark follows.
  await web.receive({ type: "open", href: at("sub/c.md") });
  assert.deepEqual([panel, heading(page), marked(view)], [note, "C", at("sub/c.md")]);
  note.active = true;
  await commands.get("mdplus.back")();
  assert.deepEqual([heading(page), marked(view)], ["A", at("a.md")]);
  // A link to a label of another note; what the page before still sends is not taken for the new page's.
  const old = pageOf(page).id;
  await page.receive({ type: "open", href: "sub/b.md#sec:two", y: 300, page: old });
  assert.deepEqual([heading(page), pageOf(page).hash, note.title, marked(view)], ["B", "sec:two", "Preview b.md", at("sub/b.md")]);
  assert.deepEqual(ran.at(-1), ["setContext", "mdplus.canGoBack", true]);
  await page.receive({ type: "open", href: "./", y: 7, page: old });
  assert.equal(heading(page), "B");
  assert.deepEqual([listeners.change.length, listeners.ranges.length, listeners.selection.length, listeners.close.length], [1, 1, 1, 1], "the pages before have let go");

  await commands.get("mdplus.back")();
  assert.deepEqual([heading(page), pageOf(page).y], ["A", 300]);
  fs.writeFileSync(at("sub/b.md"), "# B2\n");
  await wait(200);
  assert.ok(!page.posted.some((m) => /B2/.test(m.root)), "the note left is no longer followed");
  assert.deepEqual(ran.at(-1), ["setContext", "mdplus.canGoBack", false]);
  await commands.get("mdplus.back")();
  assert.equal(heading(page), "A", "nothing before it");
  // The list asks for its mark when its page loads; without the preview there is none, and the next click makes one.
  await web.receive({ type: "list" });
  assert.equal(marked(view), at("a.md"));
  note.dispose();
  assert.equal(marked(view), "");
  await web.receive({ type: "open", href: at("a.md") });
  assert.ok(last() !== note && heading(panel.webview) === "A");
});

test("panel: a folder's link in the preview leads to the list beside it, which goes back to where it was", async (t) => {
  const { dir, at, view, web, note, page } = await openNote(t, "sub/b.md");
  await page.receive({ type: "open", href: `${at("sub")}/` });
  assert.ok(await until(() => heading(web) === "sub"));
  assert.deepEqual([panel, heading(page), view.title, view.reveals, marked(view)], [note, "B", "Notes sub", 1, at("sub/b.md")]);
  await page.receive({ type: "open", href: `${dir}/`, side: true });
  assert.ok(panel !== note && panel !== view, "Cmd+click: a new panel");
  panel.dispose();
  view.active = true;
  await commands.get("mdplus.back")();
  assert.ok(await until(() => heading(web) === path.basename(dir)));
  // Without a list, the folder opens in the preview; from there too a note goes beside it.
  view.dispose();
  await page.receive({ type: "open", href: `${at("sub")}/` });
  assert.ok(await until(() => heading(page) === "sub"));
  await page.receive({ type: "open", href: at("sub/c.md") });
  assert.ok(panel !== note);
  assert.deepEqual([heading(panel.webview), heading(page), marked(note)], ["C", "sub", at("sub/c.md")]);
  panel.dispose();
});

test("panel: a list and its note never share a column", async (t) => {
  const { at, view, web, note, last } = await openNote(t, "a.md");
  t.after(() => { vscode.window.tabGroups.all = []; });
  note.viewColumn = 1;                       // dragged over the list
  await web.receive({ type: "open", href: at("sub/b.md") });
  assert.deepEqual([panel, note.viewColumn, note.keptFocus, heading(note.webview)], [note, 2, true, "B"]);
  // A new preview takes a column that is there: the next one, else the one before.
  const columns = (...cs) => { vscode.window.tabGroups.all = cs.map((viewColumn) => ({ viewColumn, tabs: [] })); };
  for (const [mine, there, want] of [[2, [1, 2, 3], 3], [2, [1, 2], 1], [3, [1, 2, 3], 2]]) {
    panel.dispose(); view.viewColumn = mine; columns(...there);
    await web.receive({ type: "open", href: at("a.md") });
    assert.equal(last().viewColumn, want, JSON.stringify(there));
  }
});

test("panel: other links: a folder, a label here, a file that is no note, a note that is missing", async (t) => {
  const { at, view, web, page } = await openNote(t, "a.md");
  await page.receive({ type: "open", href: "data.csv" });
  assert.deepEqual([ran.at(-1)[0], ran.at(-1)[1].fsPath], ["vscode.open", at("data.csv")]);
  await page.receive({ type: "open", href: "gone.md" });
  assert.deepEqual([ran.at(-1)[0], ran.at(-1)[1].fsPath, heading(page)], ["vscode.open", at("gone.md"), "A"]);
  await page.receive({ type: "open", href: "a.md#x%20y" });
  assert.deepEqual(page.posted.at(-1), { type: "jump", hash: "x y" });
  // A folder in the list opens in the list's panel.
  await web.receive({ type: "open", href: "sub" });
  assert.ok(await until(() => heading(web) === "sub"));
  assert.match(web.html, /<nav class="crumbs" aria-label="Folders"><a href=/);
  assert.equal(view.title, "Notes sub");
});

test("panel: a note with a panel of its own is brought to the front; Cmd+click opens a new panel", async (t) => {
  const { at, view, web, last, note, page } = await openNote(t, "sub/b.md");
  await web.receive({ type: "open", href: at("a.md"), side: true });
  const second = last();
  assert.ok(second !== view && second !== note);
  assert.deepEqual([heading(second.webview), second.viewColumn, heading(page), marked(view)], ["A", 2, "B", at("sub/b.md")], "the list's preview stays");
  await second.webview.receive({ type: "open", href: "sub/b.md#sec:two" });
  assert.deepEqual([note.reveals, page.posted.at(-1), heading(second.webview), panel], [1, { type: "jump", hash: "sec:two" }, "A", second]);
  // From the list too, and that panel is then the list's.
  await web.receive({ type: "open", href: at("a.md") });
  assert.deepEqual([second.reveals, panel, heading(page), marked(view)], [1, second, "B", at("a.md")]);
  await web.receive({ type: "open", href: at("sub/c.md") });
  assert.deepEqual([heading(second.webview), heading(page)], ["C", "B"]);
});

test("panel: a note no editor shows follows the file on disk, and a comment on it is written there", async (t) => {
  settings.author = "tester";
  const { at, page: web } = await openNote(t, "a.md");
  const file = at("sub/b.md"), text = fs.readFileSync(file, "utf8");
  // VS Code may hold an old document of it, which it does not keep up to date outside the workspace.
  const doc = { languageId: "markdown", uri: vscode.Uri.file(file), text, isDirty: false, getText() { return this.text; }, positionAt: (o) => o, get lineCount() { return this.text.split("\n").length; } };
  open.push(doc);
  t.after(() => { open.splice(open.indexOf(doc), 1); vscode.window.tabGroups.all = []; settings.author = ""; });
  await web.receive({ type: "open", href: "sub/b.md" });
  await wait(100);
  fs.writeFileSync(file, text.replace("Some text", "Some new text"));
  assert.ok(await until(() => web.posted.some((m) => /Some new text/.test(m.root))));
  const { rev } = web.posted.findLast((m) => m.rev), n = applied.length;
  await web.receive({ type: "edit", id: 1, edit: { op: "add", rev, l: [2, 3], pieces: [{ t: "new" }], text: "Why?" } });
  assert.deepEqual(web.posted.find((m) => m.type === "done").result, { ok: true, exact: true });
  assert.equal(fs.readFileSync(file, "utf8"), text.replace("Some text", "Some {==new==}{>>@tester: Why?<<} text"));
  assert.equal(applied.length, n, "not through an unsaved document");
  assert.equal(fs.readFileSync(at("a.md"), "utf8"), NOTES["a.md"], "the note before is as it was");
  assert.ok(await until(() => /class="cm-thread"/.test(web.html)));

  // Shown in a tab, the document is the note again: the comment is an edit of it.
  doc.text = fs.readFileSync(file, "utf8");
  vscode.window.tabGroups.all = [{ tabs: [{ input: { uri: doc.uri } }] }];
  await web.receive({ type: "edit", id: 2, edit: { op: "resolve", rev: revOf(doc.text), thread: 0 } });
  assert.equal(web.posted.findLast((m) => m.type === "done").result.ok, true);
  assert.equal(applied.length, n + 1);
  assert.equal(applied.at(-1).edits[0].uri, doc.uri);
});

test("panel: a landing page follows its notes live; the go-to box gets the project's notes", async (t) => {
  const { at, web, last } = await openFolder(t, NOTES, "sub");
  assert.equal(heading(web), "sub");
  await wait(100);
  fs.writeFileSync(at("sub/new.md"), "# Brand new\n");
  assert.ok(await until(() => web.posted.some((m) => m.type === "update" && /Brand new/.test(m.root))));
  await web.receive({ type: "open", href: at("sub/b.md") });
  const page = last().webview;
  assert.match(page.html, /<a href="[^"]*">sub<\/a><\/nav>\n<div class="crumb-acts"><button class="goto"/);
  await page.receive({ type: "notes" });
  assert.ok(await until(() => page.posted.some((m) => m.type === "notes")));
  assert.deepEqual(page.posted.find((m) => m.type === "notes").list.map((n) => [n.file, n.title, n.open, n.href]).sort(),
    [["a.md", "A", 0, at("a.md")], ["sub/b.md", "B", 0, at("sub/b.md")], ["sub/c.md", "C", 1, at("sub/c.md")], ["sub/new.md", "Brand new", 0, at("sub/new.md")]]);
});

test("panel: Open notes takes the active note's folder, the preview's, or the project's", async (t) => {
  const { dir, at, view, web, last } = await openFolder(t);
  // From a text editor, over it; its preview goes with the list.
  const doc = { languageId: "markdown", uri: vscode.Uri.file(at("sub/b.md")), getText: () => "# B\n", lineCount: 1 };
  editor = { document: doc };
  commands.get("mdplus.openPreview")();
  const note = last();
  commands.get("mdplus.openNotes")();
  const second = last();
  editor = undefined;
  assert.ok(await until(() => heading(second.webview) === "sub"));
  assert.deepEqual([second.viewColumn, marked(second)], [1, at("sub/b.md")]);
  await second.webview.receive({ type: "open", href: at("sub/c.md") });
  assert.deepEqual([panel, heading(note.webview)], [second, "C"]);
  // From the preview: it stays, and the list it goes with comes to the front.
  note.active = true;
  commands.get("mdplus.openNotes")();
  assert.deepEqual([panel, second.reveals, heading(note.webview)], [second, 1, "C"]);
  // Without a list, one opens in another column than the preview's.
  second.dispose(); note.viewColumn = 3;
  vscode.window.tabGroups.all = [2, 3].map((viewColumn) => ({ viewColumn, tabs: [] }));
  t.after(() => { vscode.window.tabGroups.all = []; });
  commands.get("mdplus.openNotes")();
  const third = last();
  assert.ok(third !== second && await until(() => heading(third.webview) === "sub"));
  assert.deepEqual([third.viewColumn, marked(third), heading(note.webview)], [2, at("sub/c.md"), "C"]);
  // One that shows the folder already is used, but not over the preview.
  await third.webview.receive({ type: "open", href: `${dir}/` });
  third.viewColumn = 3;
  await note.webview.receive({ type: "open", href: "../a.md" });
  commands.get("mdplus.openNotes")();
  assert.deepEqual([panel, view.reveals, marked(view), marked(third)], [third, 2, at("a.md"), ""]);
  note.active = false;
  view.active = true;
  commands.get("mdplus.openNotes")();
  assert.deepEqual([panel, view.reveals], [third, 2], "from the list itself: nothing to do");
  view.active = false;
  vscode.workspace.workspaceFolders = [{ uri: vscode.Uri.file(at("sub")) }];
  t.after(() => delete vscode.workspace.workspaceFolders);
  commands.get("mdplus.openNotes")();
  assert.equal(view.reveals, 3, "the project's top folder, which this panel shows");
  delete vscode.workspace.workspaceFolders;
  informed.length = 0;
  commands.get("mdplus.openNotes")();
  assert.match(informed[0], /open a note or a folder first/);
});

test("panel: in a custom editor, another note opens as an editor in the same column, at its label", async (t) => {
  const { at, view, web: first, last } = await openFolder(t);
  await first.receive({ type: "open", href: at("sub/c.md") });
  const { provider } = customEditors.get("mdplus.previewEditor");
  const docOf = (f) => ({ languageId: "markdown", uri: vscode.Uri.file(at(f)), isDirty: false, getText: () => fs.readFileSync(at(f), "utf8"), lineCount: 3 });
  const tab = Object.assign(makePanel("a.md", {}), { viewColumn: 2 }), next = makePanel("b.md", {});
  provider.resolveCustomTextEditor(docOf("a.md"), tab);
  t.after(() => { tab.dispose(); next.dispose(); });
  await tab.webview.receive({ type: "open", href: "sub/b.md#sec:two" });
  const [cmd, uri, type, where] = ran.at(-1);
  assert.deepEqual([cmd, uri.fsPath, type, where], ["vscode.openWith", at("sub/b.md"), "mdplus.previewEditor", { viewColumn: 2, preview: true }]);
  // (The stub's openWith opens nothing.) VS Code makes the editor while the command runs:
  const run = vscode.commands.executeCommand;
  t.after(() => { vscode.commands.executeCommand = run; });
  vscode.commands.executeCommand = async (...args) => { ran.push(args); if (args[0] === "vscode.openWith" && !next.webview.html) provider.resolveCustomTextEditor(docOf("sub/b.md"), next); };
  await tab.webview.receive({ type: "open", href: "sub/b.md#sec:two" });
  assert.deepEqual([heading(next.webview), pageOf(next.webview).hash, next.webview.posted.length], ["B", "sec:two", 0]);
  await tab.webview.receive({ type: "open", href: "sub/b.md#sec:two" });
  assert.deepEqual(next.webview.posted, [{ type: "jump", hash: "sec:two" }], "open already: it goes to the label");
  assert.equal(heading(tab.webview), "A", "the editor of a.md stays on a.md");
  // A folder has no editor: a panel shows it, in another column.
  vscode.window.tabGroups.all = [1, 2].map((viewColumn) => ({ viewColumn, tabs: [] }));
  t.after(() => { vscode.window.tabGroups.all = []; });
  await tab.webview.receive({ type: "open", href: "sub/" });
  const made = last();
  assert.ok(made !== view && made.viewColumn === 1 && await until(() => heading(made.webview) === "sub"));
  // Open notes from there: a custom editor stays on its note, so the list gets a preview of its own.
  tab.active = true;
  commands.get("mdplus.openNotes")();
  tab.active = false;
  await first.receive({ type: "open", href: at("sub/b.md") });
  assert.equal(heading(tab.webview), "A");
});

test("panel: Open preview, Back and Open notes are where the manifest says", () => {
  const { menus, commands: cmds } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../vscode/package.json"), "utf8")).contributes;
  assert.ok(cmds.some((c) => c.command === "mdplus.back" && c.icon) && cmds.some((c) => c.command === "mdplus.openNotes"));
  assert.equal(menus["editor/title"].find((m) => m.command === "mdplus.back").when, "activeWebviewPanelId == 'mdplus.preview' && mdplus.canGoBack");
  assert.equal(menus["editor/title"].find((m) => m.command === "mdplus.openPreview").alt, "mdplus.openPreviewHere");
  for (const id of ["mdplus.openPreview", "mdplus.openPreviewHere"]) assert.ok(cmds.some((c) => c.command === id && c.icon) && menus.commandPalette.some((m) => m.command === id));
  assert.match(menus["explorer/context"].find((m) => m.command === "mdplus.openNotes").when, /explorerResourceIsFolder/);
});
