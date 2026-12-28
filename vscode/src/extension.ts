// VS Code extension: adds the mdplus markdown-it plugins to the built-in Markdown preview, and has
// a preview panel of its own (panel.ts) that shows the page as `mdplus render` writes it.
// Settings come from the same config discovery as the CLI, per previewed document.
import fs from "node:fs";
import os from "node:os";
import * as vscode from "vscode";
import { markdown, mdplusPlugin } from "../../src/markdown.js";
import { makeContext } from "../../src/render.js";
import { back, openNotes, openPreview, pluginsReady, previewEditor, zoom } from "./panel.js";
export { pluginsReady };   // for the tests

// Rules of other preview plugins that render the same syntax as mdplus; mdplus takes precedence
// (listed in the README): VS Code's math (markdown.math.enabled) and MyST's math, ::: fences and
// front matter; Obsidian alerts' callouts. Other features of those extensions are untouched.
const OVERLAPS = {
  block: ["math_block", "colon_fence", "admonition_from_blockquote"],
  inline: ["math_inline", "math_inline_block", "math_inline_bare_block"],
  core: ["convert_front_matter", "admonition_line_offset", "admonition_numbering"],
};

// VS Code parses with env.currentDocument unset (it is only set when rendering), so the note
// is found among the open documents by its text; the active editor is the fallback.
function documentPath(env: any, src: string): string {
  if (env?.currentDocument?.fsPath) return env.currentDocument.fsPath;
  const doc = vscode.workspace.textDocuments.find((d) => d.languageId === "markdown" && d.getText() === src);
  return doc?.uri.fsPath ?? vscode.window.activeTextEditor?.document.uri.fsPath ?? "";
}

/** The name on comments made here: the mdplus.author setting, else the user name. */
export function author(): string {
  const set = vscode.workspace.getConfiguration?.("mdplus").get<string>("author")?.replace(/[^\w.-]/g, "");
  if (set) return set;
  try { return os.userInfo().username; } catch { return "me"; }
}

/** The line that holds a block's threads, when `line` is in a display (its closing line) or on a
 *  ::: block's opening line (that line); with nothing selected, also on a figure's image line or a
 *  table's caption (their last line); else -1. */
export function blockThreadLine(src: string, line: number, selected = false): number {
  const on = (m: [number, number] | undefined) => !selected && m && line >= m[0] && line < m[1];
  for (const t of markdown().parse(src, {}) as any[]) {
    if (t.type === "figure_open" && on(t.map)) return t.map[1] - 1;
    if (t.type === "capfig_open" && on(t.meta?.capMap)) return t.meta.capMap[1] - 1;
    if (!t.map) continue;
    if (t.type === "mdplus_math_block" && line >= t.map[0] && line < t.map[1]) return t.map[1] - 1;
    if (t.type === "container_mdplus_open" && line === t.map[0]) return line;
  }
  return -1;
}

// "mdplus: Add comment": wraps the selection as {==selection==}{>>@author: <<} with the cursor in
// the comment; with no selection (or one over several paragraphs, which a highlight cannot span)
// it inserts a comment at the cursor (at the selection's end). In a display, or on a ::: line, it
// starts a thread on the whole block, at the end of the line that holds them, since a comment in
// the TeX or the block's title would break it. On a figure's image line or a table's caption with
// nothing selected, it starts one on the whole figure or table (a selection there is highlighted).
function addComment() {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  const text = editor.document.getText(editor.selection), who = author();
  const block = blockThreadLine(editor.document.getText(), editor.selection.start.line, !!text.trim());
  if (block >= 0) return editor.insertSnippet(new vscode.SnippetString(` {>>@${who}: $0<<}`), editor.document.lineAt(block).range.end);
  const snip = (s: string) => s.replace(/[\\$}]/g, "\\$&");
  if (text.trim() && !/\n\s*\n/.test(text)) return editor.insertSnippet(new vscode.SnippetString(`{==${snip(text)}==}{>>@${who}: $0<<}`));
  return editor.insertSnippet(new vscode.SnippetString(`{>>@${who}: $0<<}`), editor.selection.end);
}

// "mdplus: Suggest change": wraps the selection as {~~selection~>selection~~}{>>@author: <<} with the
// new half selected for typing over (Tab goes on to the reason); with nothing selected, it inserts
// {++…++}{>>@author: <<} at the cursor. A suggestion stays within one paragraph and out of displays,
// ::: lines and other marks; there it says so and changes nothing.
function suggestChange() {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  const text = editor.document.getText(editor.selection), who = author();
  const no = (why: string) => { vscode.window.showInformationMessage(`mdplus: ${why}`); };
  if (blockThreadLine(editor.document.getText(), editor.selection.start.line, true) >= 0) return no("a display or a ::: line takes comments, not suggestions: use Add comment.");
  if (/\n[ \t]*\n/.test(text)) return no("a suggestion stays within one paragraph.");
  // Inside a mark or comment: more opened than closed in its paragraph before the selection.
  const lines = editor.document.getText().split("\n"), { line, character } = editor.selection.start;
  let a = line;
  while (a > 0 && lines[a - 1]?.trim()) a--;
  const before = [...lines.slice(a, line), (lines[line] ?? "").slice(0, character ?? 0)].join("\n");
  const inside = (before.match(/\{(==|\+\+|--|~~|>>)/g) ?? []).length > (before.match(/(==|\+\+|--|~~|<<)\}/g) ?? []).length;
  if (inside || /\{(==|\+\+|--|~~|>>)|(==|\+\+|--|~~|<<)\}|~>/.test(text)) return no("the selection overlaps a comment or a suggestion: reply to that thread instead.");
  const snip = (s: string) => s.replace(/[\\$}]/g, "\\$&");
  if (!text) return editor.insertSnippet(new vscode.SnippetString(`{++$1++}{>>@${who}: $2<<}`), editor.selection.end);
  return editor.insertSnippet(new vscode.SnippetString(`{~~${snip(text)}~>\${1:${snip(text)}}~~}{>>@${who}: $2<<}`));
}

export function activate(context?: vscode.ExtensionContext) {
  context?.subscriptions.push(vscode.commands.registerCommand("mdplus.addComment", addComment),
    vscode.commands.registerCommand("mdplus.suggestChange", suggestChange),
    vscode.commands.registerCommand("mdplus.openPreview", () => openPreview(author)),
    vscode.commands.registerCommand("mdplus.openPreviewHere", () => openPreview(author, true)),
    vscode.commands.registerCommand("mdplus.openNotes", (folder?: vscode.Uri) => openNotes(author, folder?.fsPath ? folder : undefined)),
    vscode.commands.registerCommand("mdplus.back", back),
    vscode.commands.registerCommand("mdplus.zoomIn", () => zoom("in")),
    vscode.commands.registerCommand("mdplus.zoomOut", () => zoom("out")),
    vscode.commands.registerCommand("mdplus.resetZoom", () => zoom("reset")),
    vscode.window.registerCustomEditorProvider("mdplus.previewEditor", previewEditor(author), { webviewOptions: { retainContextWhenHidden: true, enableFindWidget: true } }));
  // The built-in preview draws plugins' blocks once they are loaded (browser plugins' it leaves to VS Code).
  pluginsReady().then((any) => { if (any) vscode.commands.executeCommand?.("markdown.preview.refresh"); });
  return {
    extendMarkdownIt(md: any) {
      // Other extensions add their rules after this one, so overlapping rules are switched off
      // just before each parse (cheap: disable() is a no-op for rules already off or absent).
      const parse = md.parse.bind(md);
      md.parse = (src: string, env: any) => {
        md.block.ruler.disable(OVERLAPS.block, true);
        md.inline.ruler.disable(OVERLAPS.inline, true);
        md.core.ruler.disable(OVERLAPS.core, true);
        return parse(src, env);
      };
      md.use(mdplusPlugin, {
        resolve(env: any, src: string) {
          if (!env || env.mdplus) return;
          env.mdplus = makeContext(documentPath(env, src), src, { images: "link", fragment: true, sourceMap: true }).ctx;
        },
      });
      // This preview does not splice included files in: an include line shows as a plain link.
      md.core.ruler.push("mdplus_include_link", (state: any) => {
        for (const t of state.tokens) {
          const k = t.type === "inline" ? t.children : null, last = k?.[k.length - 1];
          if (last?.type === "text" && /^\{\.include\}\s*$/.test(last.content) && k[k.length - 2]?.type === "link_close") k.pop();
        }
      });
      // A project theme (theme.css in the config) is applied with an inline <style>.
      md.core.ruler.push("mdplus_theme", (state: any) => {
        const css = (state.env?.mdplus?.settings.theme.css ?? []).map((f: string) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } }).join("\n");
        if (state.inlineMode || !css.trim()) return;
        const t = new state.Token("html_block", "", 0);
        t.content = `<style>\n${css}\n</style>\n`;
        state.tokens.unshift(t);
      });
      return md;
    },
  };
}

export function deactivate() {}
