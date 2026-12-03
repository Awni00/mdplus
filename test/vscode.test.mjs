// The VS Code extension, called the way VS Code 1.143 calls it: extendMarkdownIt on the preview's
// markdown-it instance (which may already carry the built-in math plugin), md.parse with
// env.currentDocument unset, then the renderer with a different env (VS Code caches tokens).
import assert from "node:assert/strict";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import MarkdownIt from "markdown-it";

// A stub of the vscode API: the open documents and the active editor.
const open = [];
const commands = new Map(), settings = {};
let editor;
const vscode = {
  workspace: { get textDocuments() { return open; }, getConfiguration: () => ({ get: (k) => settings[k] }) },
  window: { get activeTextEditor() { return editor; } },
  commands: { registerCommand: (id, fn) => { commands.set(id, fn); return { dispose() {} }; } },
  SnippetString: class { constructor(value) { this.value = value; } },
};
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

test("vscode: equations are numbered by mdplus, not taken by the built-in math plugin", () => {
  const html = preview(tourText);
  assert.doesNotMatch(html, /BUILTIN|ADMONITION/);
  assert.match(html, /<div class="math-display" id="eq:kl">/);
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
  const off = preview("---\ntoc: false\n---\n## A\n");
  assert.doesNotMatch(off, /mdplus-layout|class="toc"/);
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
  assert.match(html, /<mark class="cm">claim<\/mark>/);
  assert.match(html, /<p data-l="0,1">/, "source lines, for comments made from a preview");
  assert.match(html, /<\/p>\n<div class="cm-below"><span class="cm-thread" data-a="1" data-t="0"><span class="cm-c" data-a="1"><b class="cm-by">awni<\/b>Source\?<\/span><span class="cm-c" data-a="2"><b class="cm-by">claude<\/b>Added\.<\/span><\/span><\/div>/);
});

test("vscode: Add comment wraps the selection, or inserts a comment at the cursor", () => {
  const subscriptions = [];
  ext.activate({ subscriptions });
  assert.equal(subscriptions.length >= 1, true);
  const run = (text) => {
    const calls = [];
    editor = { selection: { end: "END" }, document: { getText: () => text }, insertSnippet: (s, at) => calls.push([s.value, at]) };
    commands.get("mdplus.addComment")();
    return calls[0];
  };
  settings.author = "awni";
  assert.deepEqual(run("costs $5 {now}"), ["{==costs \\$5 {now\\}==}{>>@awni: $0<<}", undefined]);
  assert.deepEqual(run(""), ["{>>@awni: $0<<}", "END"]);
  assert.deepEqual(run("one\n\ntwo"), ["{>>@awni: $0<<}", "END"], "a highlight cannot span paragraphs");
  settings.author = "";
  assert.match(run("")[0], /^\{>>@[\w.-]+: \$0<<\}$/, "falls back to the user name");
  editor = undefined;
});
