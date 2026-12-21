// "mdplus: Open preview to the side": a panel with the page `mdplus render` writes for the document
// as it stands in the editor (unsaved changes included). The page is updated in place while you
// type, comments made on it become edits of the document, and editor and page scroll together.
// The page's side of this is assets/panel.js. A note's included files are followed the same way:
// typing in one updates the page, comments on their text are edits of them, and they scroll too.
// The same page is also a custom editor ("mdplus Preview" under Reopen Editor With...), which can
// be made the default for *.md; it then takes the place of the text editor in its tab.
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { applyEdit, changeOf } from "../../src/annotate.js";
import { type Spliced, splice } from "../../src/include.js";
import { rootOf } from "../../src/page.js";
import { loadPlugins, scan } from "../../src/plugins.js";
import { type RenderResult, render } from "../../src/render.js";
import { type Thread, assetDir } from "../../src/types.js";

const panels = new Map<string, vscode.WebviewPanel>();   // one per document
const revOf = (src: string) => createHash("sha1").update(src).digest("hex").slice(0, 12);
let script = "";

// Zoom. VS Code zooms only the whole window, so the page has its own: one factor for all previews,
// kept in the setting mdplus.preview.zoom. The page applies it (panel.js) and reports pinches.
const STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const clampZoom = (z: number) => Math.min(2, Math.max(0.5, Math.round((Number.isFinite(z) ? z : 1) * 100) / 100));
const zoomNow = () => clampZoom(vscode.workspace.getConfiguration("mdplus").get<number>("preview.zoom") ?? 1);
function saveZoom(z: number) {
  z = clampZoom(z);
  const config = vscode.workspace.getConfiguration("mdplus");
  // In the workspace settings if they set it, else in the user settings (where 100% is no entry).
  if (config.inspect("preview.zoom")?.workspaceValue !== undefined) return config.update("preview.zoom", z, vscode.ConfigurationTarget.Workspace);
  return config.update("preview.zoom", z === 1 ? undefined : z, vscode.ConfigurationTarget.Global);
}
/** "mdplus: Zoom in / Zoom out / Reset zoom": the next step up or down, or 100%. */
export function zoom(how: "in" | "out" | "reset") {
  const z = zoomNow();
  if (how === "reset") return saveZoom(1);
  const next = how === "in" ? STEPS.find((s) => s > z + 0.001) : [...STEPS].reverse().find((s) => s < z - 0.001);
  return next === undefined ? undefined : saveZoom(next);
}

// Light or dark. The page starts as the setting mdplus.preview.theme says ("vscode": as the VS Code
// theme, which it then follows); a click on the toggle picks one for that page, as on the serve page.
type Theme = "light" | "dark";
const themeSetting = () => { const t = vscode.workspace.getConfiguration("mdplus").get<string>("preview.theme"); return t === "light" || t === "dark" ? t : "vscode"; };
const vscodeTheme = (): Theme => [vscode.ColorThemeKind.Dark, vscode.ColorThemeKind.HighContrast].includes(vscode.window.activeColorTheme.kind) ? "dark" : "light";

// Plugins: every installed one is loaded once (a render cannot wait for one). Until then their blocks
// show as code, and a page that has one is drawn again when they are in. True when there are any.
let plugins: Promise<boolean> | undefined;
export const pluginsReady = () => (plugins ??= loadPlugins().then(() => scan().all.length > 0));

export function openPreview(author: () => string) {
  const doc = vscode.window.activeTextEditor?.document;
  if (!doc || doc.languageId !== "markdown") return;
  const key = doc.uri.toString(), open = panels.get(key);
  if (open) return open.reveal(undefined, true);
  const panel = vscode.window.createWebviewPanel("mdplus.preview", `Preview ${path.basename(doc.uri.path)}`,
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, retainContextWhenHidden: true, enableFindWidget: true });
  panels.set(key, panel);
  show(panel, doc, author, vscode.ViewColumn.One);
}

/** The custom editor: VS Code makes the panel, in the tab where the text editor would be. */
export const previewEditor = (author: () => string): vscode.CustomTextEditorProvider => ({
  resolveCustomTextEditor(document, panel) { show(panel, document, author, vscode.ViewColumn.Beside); },
});

// Draws the document's page in the panel and keeps the two in step. `column` is where the text
// editor opens for a double click on the page when the document is not shown in one.
function show(panel: vscode.WebviewPanel, doc: vscode.TextDocument, author: () => string, column: vscode.ViewColumn) {
  const uri = doc.uri, key = uri.toString();
  script ||= ["panel.js", "comments.js"].map((f) => fs.readFileSync(path.join(assetDir(), f), "utf8")).join("\n");

  const file = uri.scheme === "file" ? uri.fsPath : "", dir = path.dirname(file);
  // Images load from the note's folder and the workspace; other folders are added when a note uses them.
  const roots = [...(file ? [dir] : []), ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath)];
  const options = () => ({ enableScripts: true, localResourceRoots: roots.map((r) => vscode.Uri.file(r)) });
  const webview = panel.webview, nonce = randomBytes(16).toString("hex");
  webview.options = options();

  // What the page shows (the note with its includes spliced in): the edits it sends are checked against this.
  let shown: { src: string; rev: string; threads: Thread[]; styleKey: string; spliced: Spliced } | undefined;
  let files = new Set<string>();      // the included files
  // Included files as they stand in their editors, unsaved changes included.
  const read = (abs: string) => vscode.workspace.textDocuments.find((d) => d.uri.scheme === "file" && d.uri.fsPath === abs)?.getText() ?? fs.readFileSync(abs, "utf8");
  let grown = false, deps = new Set<string>(), timer: NodeJS.Timeout | undefined, quiet = 0;
  let picked: Theme | undefined;      // the toggle's choice on this page, kept for when the whole page loads again
  const serveFile = (abs: string) => {
    if (!roots.some((r) => abs.startsWith(r + path.sep))) { roots.push(path.dirname(abs)); grown = true; }
    return webview.asWebviewUri(vscode.Uri.file(abs)).toString();
  };

  function draw() {
    let r: RenderResult;
    try {
      // __mdplusTheme: "vscode" while the page follows VS Code's theme, else the theme it keeps.
      // The page's version (rev) is that of the spliced source, known after the render.
      const pageTheme = picked ?? themeSetting();
      r = render(doc.getText(), file, { read, images: "serve", serveFile, sourceMap: true, nonce, reload: `window.__mdplusEdit = ${JSON.stringify({ rev: "__MDPLUS_REV__", author: author() }).replace(/</g, "\\u003c")};\nwindow.__mdplusTheme = "${pageTheme}";\n${script}` });
    } catch (e: any) { vscode.window.setStatusBarMessage(`mdplus: ${e.message}`, 8000); return; }
    const src = r.spliced.src, rev = revOf(src);
    r.html = r.html.replace("__MDPLUS_REV__", rev);
    deps = new Set(r.deps);
    files = new Set(r.spliced.files.slice(1));
    for (const d of deps) watch(path.dirname(d));
    // The whole page is loaded only at first and when its stylesheets change; otherwise the page swaps its content.
    if (shown && !grown && r.styleKey === shown.styleKey) webview.postMessage({ type: "update", root: rootOf(r.html), rev });
    else {
      if (grown) webview.options = options();
      const theme = picked ?? (themeSetting() === "vscode" ? vscodeTheme() : themeSetting());
      const csp = `default-src 'none'; img-src ${webview.cspSource} https: data:; style-src 'unsafe-inline'; font-src data:; script-src 'nonce-${nonce}'`;
      // Scripts run only with the nonce (so none from the note's own HTML). The theme and the zoom are
      // set on the root here, so that the page is drawn with them from the start.
      const z = zoomNow(), zoomed = z === 1 ? "" : ` data-zoom="${z}" style="font-size: ${16 * z}px"`;
      webview.html = r.html.replace('<html lang="en">\n<head>', `<html lang="en" data-theme="${theme}"${zoomed}>\n<head>\n<meta http-equiv="Content-Security-Policy" content="${csp}">`);
    }
    grown = false;
    shown = { src, rev, threads: r.threads, styleKey: r.styleKey, spliced: r.spliced };
    if (r.pending) pluginsReady().then(() => { if (!gone) draw(); });
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(draw, 50); };

  // Config, macros, bibliography and theme files: the page is drawn again when one changes. (The
  // note itself is followed through the editor's document.)
  const watchers = new Map<string, fs.FSWatcher>();
  function watch(folder: string) {
    if (watchers.has(folder)) return;
    try {
      watchers.set(folder, fs.watch(folder, (_ev, name) => { const p = name && path.join(folder, name.toString()); if (p && p !== file && deps.has(p)) later(); }));
    } catch { /* folder gone */ }
  }

  // One edit from the page (add, reply, resolve, suggest …), applied through the editor so that undo
  // works and unsaved text is fine. Refused unless the document is exactly the text the page shows.
  // "source" only reads: a selection's source, for the Suggest composer.
  async function edit(m: any) {
    const done = (result: object) => webview.postMessage({ type: "done", id: m.id, result });
    try {
      doc = await vscode.workspace.openTextDocument(uri);
      const now = splice(doc.getText(), file, read), src = now.src;
      if (!shown || m.edit?.rev !== shown.rev || src !== shown.src) return done({ error: "The note changed since this page was drawn. Try again." });
      const r = applyEdit(src, shown.threads, m.edit, author());
      if (m.edit.op === "source") return done({ ok: true, text: r.text });
      // Made on the spliced source, the edit goes to the one file it falls in.
      const c = now.toFile(changeOf(src, r.src));
      if (!c) return done({ error: "This edit would span two files of the note: comment within one file." });
      const target = c.file === file ? doc : await vscode.workspace.openTextDocument(vscode.Uri.file(c.file)), change = new vscode.WorkspaceEdit();
      change.replace(target.uri, new vscode.Range(target.positionAt(c.start), target.positionAt(c.end)), c.text);
      quiet = Date.now() + 300;
      return done((await vscode.workspace.applyEdit(change)) ? { ok: true, exact: r.exact } : { error: "VS Code did not apply the edit." });
    } catch (e: any) { return done({ error: e.message }); }
  }

  // Scroll sync. `quiet` keeps a move of the editor that the page asked for from coming back to the page.
  // The page counts lines of the spliced source; an included file's editor scrolls with its own part.
  const editor = (f = file) => vscode.window.visibleTextEditors.find((e) => (f === file ? e.document.uri.toString() === key : e.document.uri.scheme === "file" && e.document.uri.fsPath === f));
  const toPage = (type: string, line: number | undefined, d: vscode.TextDocument = doc) => {
    if (line === undefined || Date.now() <= quiet) return;
    const at = d === doc || mine(d) ? shown?.spliced.lineOf(file, line) ?? line : shown?.spliced.lineOf(d.uri.fsPath, line);
    if (at != null) webview.postMessage({ type, line: at });
  };
  // A page line in an editor: its own file's, if that is shown; else the nearest line of the note.
  function fromPage(line: number): { e?: vscode.TextEditor; uri: vscode.Uri; line: number } {
    const sp = shown?.spliced, o = sp?.origin(line), mainLine = (l: number) => ({ e: editor(), uri, line: Math.min(l, doc.lineCount - 1) });
    if (!sp) return mainLine(line);
    const e = o && o.file !== file ? editor(o.file) : undefined;
    if (e) return { e, uri: e.document.uri, line: Math.min(o!.line, e.document.lineCount - 1) };
    for (let l = line; l >= 0; l--) { const p = sp.origin(l); if (p?.file === file) return mainLine(p.line); }
    return mainLine(0);
  }
  webview.onDidReceiveMessage((m: any) => {
    if (m.type === "edit") return edit(m);
    if (m.type === "zoom") return saveZoom(+m.zoom);       // a pinch or Ctrl+wheel on the page
    if (m.type === "theme") { picked = m.theme === "dark" ? "dark" : "light"; return; }   // a click on the toggle
    if (m.type === "ready") { quiet = 0; return toPage("scroll", editor()?.visibleRanges[0]?.start.line || undefined); }
    if (m.type === "open" && file) {
      let rel = String(m.href).split(/[?#]/)[0];
      try { rel = decodeURIComponent(rel); } catch { /* as written */ }
      return rel && vscode.commands.executeCommand("vscode.open", vscode.Uri.file(path.resolve(dir, rel)));
    }
    if (m.type !== "scroll" && m.type !== "reveal") return;
    const to = fromPage(Math.max(0, m.line | 0)), at = new vscode.Range(to.line, 0, to.line, 0);
    quiet = Date.now() + 300;
    if (m.type === "scroll") return to.e?.revealRange(at, vscode.TextEditorRevealType.AtTop);
    // A double click opens the text it is on in its own file, even one no editor shows yet.
    const o = shown?.spliced.origin(Math.max(0, m.line | 0));
    const go = o && o.file !== file ? { uri: vscode.Uri.file(o.file), line: o.line, e: editor(o.file) } : to;
    return vscode.window.showTextDocument(go.uri, { viewColumn: go.e?.viewColumn ?? editor()?.viewColumn ?? column, preserveFocus: true, selection: new vscode.Range(go.line, 0, go.line, 0) });
  });

  const mine = (d: vscode.TextDocument) => d.uri.toString() === key;
  const ours = (d: vscode.TextDocument) => mine(d) || (d.uri.scheme === "file" && files.has(d.uri.fsPath));
  const subs = [
    vscode.workspace.onDidChangeTextDocument((e) => { if (ours(e.document) && e.contentChanges.length) { if (mine(e.document)) doc = e.document; later(); } }),
    vscode.window.onDidChangeTextEditorVisibleRanges((e) => { if (ours(e.textEditor.document)) toPage("scroll", e.visibleRanges[0]?.start.line, e.textEditor.document); }),
    vscode.window.onDidChangeTextEditorSelection((e) => { if (ours(e.textEditor.document)) toPage("reveal", e.selections[0]?.active.line, e.textEditor.document); }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("mdplus.preview.zoom")) webview.postMessage({ type: "zoom", zoom: zoomNow() });
      // A new starting theme: the page takes it, in place of what the toggle picked.
      if (e.affectsConfiguration("mdplus.preview.theme")) { picked = undefined; webview.postMessage({ type: "theme", theme: themeSetting() }); }
    }),
  ];
  let gone = false;
  panel.onDidDispose(() => {
    gone = true;
    if (panels.get(key) === panel) panels.delete(key);
    clearTimeout(timer);
    for (const s of subs) s.dispose();
    for (const w of watchers.values()) w.close();
  });
  draw();
}
