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

const panels = new Map<string, Host>();   // one per document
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
  if (open) return open.panel.reveal(undefined, true);
  const panel = vscode.window.createWebviewPanel("mdplus.preview", `Preview ${path.basename(doc.uri.path)}`,
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, retainContextWhenHidden: true, enableFindWidget: true });
  panels.set(key, host(panel, author, vscode.ViewColumn.One, (h) => note(h, doc)));
}

/** The custom editor: VS Code makes the panel, in the tab where the text editor would be. */
export const previewEditor = (author: () => string): vscode.CustomTextEditorProvider => ({
  resolveCustomTextEditor(document, panel) { host(panel, author, vscode.ViewColumn.Beside, (h) => note(h, document)); },
});

// A panel (or a custom editor's tab) shows one page at a time. The host is what stays when the page
// changes: the webview, its zoom and theme, and how a drawn page gets into it. The page is what is
// shown there, with its listeners and watchers.
interface Page { message(m: any): unknown; close(): void }
interface Host {
  panel: vscode.WebviewPanel;
  author: () => string;
  column: vscode.ViewColumn;          // where the text editor opens for a double click when no editor shows the note
  nonce: string;
  allow(dir: string): void;           // images may load from this folder too
  serveFile(abs: string): string;
  head(edit?: { rev: string }): string;   // the page's own scripts
  put(r: RenderResult, rev?: string): void;
}

function host(panel: vscode.WebviewPanel, author: () => string, column: vscode.ViewColumn, first: (h: Host) => Page): Host {
  const webview = panel.webview, nonce = randomBytes(16).toString("hex");
  script ||= ["panel.js", "comments.js"].map((f) => fs.readFileSync(path.join(assetDir(), f), "utf8")).join("\n");
  // Images load from the note's folder and the workspace; other folders are added when a note uses them.
  const roots = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
  let grown = true, styleKey: string | undefined;
  let picked: Theme | undefined;      // the toggle's choice on this page, kept for when the whole page loads again

  const h: Host = {
    panel, author, column, nonce,
    allow(dir) { if (!roots.includes(dir)) { roots.push(dir); grown = true; } },
    serveFile(abs) {
      if (!roots.some((r) => abs.startsWith(r + path.sep))) h.allow(path.dirname(abs));
      return webview.asWebviewUri(vscode.Uri.file(abs)).toString();
    },
    // __mdplusTheme: "vscode" while the page follows VS Code's theme, else the theme it keeps.
    head: (edit) => `window.__mdplusEdit = ${JSON.stringify({ ...edit, author: author() }).replace(/</g, "\\u003c")};\nwindow.__mdplusTheme = "${picked ?? themeSetting()}";\n${script}`,
    // The whole page is loaded only at first and when its stylesheets change; otherwise the page swaps its content.
    put(r, rev) {
      if (!grown && r.styleKey === styleKey) webview.postMessage({ type: "update", root: rootOf(r.html), rev });
      else {
        if (grown) webview.options = { enableScripts: true, localResourceRoots: roots.map((d) => vscode.Uri.file(d)) };
        const theme = picked ?? (themeSetting() === "vscode" ? vscodeTheme() : themeSetting());
        const csp = `default-src 'none'; img-src ${webview.cspSource} https: data:; style-src 'unsafe-inline'; font-src data:; script-src 'nonce-${nonce}'`;
        // Scripts run only with the nonce (so none from the note's own HTML). The theme and the zoom are
        // set on the root here, so that the page is drawn with them from the start.
        const z = zoomNow(), zoomed = z === 1 ? "" : ` data-zoom="${z}" style="font-size: ${16 * z}px"`;
        webview.html = r.html.replace('<html lang="en">\n<head>', `<html lang="en" data-theme="${theme}"${zoomed}>\n<head>\n<meta http-equiv="Content-Security-Policy" content="${csp}">`);
      }
      grown = false;
      styleKey = r.styleKey;
    },
  };

  webview.onDidReceiveMessage((m: any) => {
    if (m.type === "zoom") return saveZoom(+m.zoom);       // a pinch or Ctrl+wheel on the page
    if (m.type === "theme") { picked = m.theme === "dark" ? "dark" : "light"; return; }   // a click on the toggle
    return page.message(m);
  });
  const config = vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration("mdplus.preview.zoom")) webview.postMessage({ type: "zoom", zoom: zoomNow() });
    // A new starting theme: the page takes it, in place of what the toggle picked.
    if (e.affectsConfiguration("mdplus.preview.theme")) { picked = undefined; webview.postMessage({ type: "theme", theme: themeSetting() }); }
  });
  panel.onDidDispose(() => {
    for (const [key, p] of panels) if (p === h) panels.delete(key);
    config.dispose();
    page.close();
  });
  const page = first(h);
  return h;
}

// A note's page: draws it and keeps page and document in step.
function note(h: Host, doc: vscode.TextDocument): Page {
  const uri = doc.uri, key = uri.toString(), webview = h.panel.webview;
  const file = uri.scheme === "file" ? uri.fsPath : "", dir = path.dirname(file);
  if (file) h.allow(dir);

  // What the page shows (the note with its includes spliced in): the edits it sends are checked against this.
  let shown: { src: string; rev: string; threads: Thread[]; spliced: Spliced } | undefined;
  let files = new Set<string>();      // the included files
  // Included files as they stand in their editors, unsaved changes included.
  const read = (abs: string) => vscode.workspace.textDocuments.find((d) => d.uri.scheme === "file" && d.uri.fsPath === abs)?.getText() ?? fs.readFileSync(abs, "utf8");
  let gone = false, deps = new Set<string>(), timer: NodeJS.Timeout | undefined, quiet = 0;

  function draw() {
    let r: RenderResult;
    // The page's version (rev) is that of the spliced source, known after the render.
    try { r = render(doc.getText(), file, { read, images: "serve", serveFile: h.serveFile, sourceMap: true, nonce: h.nonce, reload: h.head({ rev: "__MDPLUS_REV__" }) }); }
    catch (e: any) { vscode.window.setStatusBarMessage(`mdplus: ${e.message}`, 8000); return; }
    const src = r.spliced.src, rev = revOf(src);
    r.html = r.html.replace("__MDPLUS_REV__", rev);
    deps = new Set(r.deps);
    files = new Set(r.spliced.files.slice(1));
    for (const d of deps) watch(path.dirname(d));
    h.put(r, rev);
    shown = { src, rev, threads: r.threads, spliced: r.spliced };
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
      const r = applyEdit(src, shown.threads, m.edit, h.author());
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
  function message(m: any) {
    if (m.type === "edit") return edit(m);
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
    return vscode.window.showTextDocument(go.uri, { viewColumn: go.e?.viewColumn ?? editor()?.viewColumn ?? h.column, preserveFocus: true, selection: new vscode.Range(go.line, 0, go.line, 0) });
  }

  const mine = (d: vscode.TextDocument) => d.uri.toString() === key;
  const ours = (d: vscode.TextDocument) => mine(d) || (d.uri.scheme === "file" && files.has(d.uri.fsPath));
  const subs = [
    vscode.workspace.onDidChangeTextDocument((e) => { if (ours(e.document) && e.contentChanges.length) { if (mine(e.document)) doc = e.document; later(); } }),
    vscode.window.onDidChangeTextEditorVisibleRanges((e) => { if (ours(e.textEditor.document)) toPage("scroll", e.visibleRanges[0]?.start.line, e.textEditor.document); }),
    vscode.window.onDidChangeTextEditorSelection((e) => { if (ours(e.textEditor.document)) toPage("reveal", e.selections[0]?.active.line, e.textEditor.document); }),
  ];
  draw();
  return {
    message,
    close() {
      gone = true;
      clearTimeout(timer);
      for (const s of subs) s.dispose();
      for (const w of watchers.values()) w.close();
    },
  };
}
