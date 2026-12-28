// "mdplus: Open preview" and "Open preview to the side": a panel with the page `mdplus render`
// writes for the document as it stands in the editor (unsaved changes included). The page is
// updated in place while you type, comments made on it become edits of the document, and editor and page scroll together.
// The page's side of this is assets/panel.js. A note's included files are followed the same way:
// typing in one updates the page, comments on their text are edits of them, and they scroll too.
// The same page is also a custom editor ("mdplus Preview" under Reopen Editor With...), which can
// be made the default for *.md; it then takes the place of the text editor in its tab.
// A link to another note, or to a folder (its landing page, with the list of its notes), opens in
// the same panel, which has a Back button; but a note clicked in a folder's list opens beside the
// list. A custom editor belongs to its file, so there the other note opens as an editor of its own
// in the same column.
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { applyEdit, changeOf } from "../../src/annotate.js";
import { type Spliced, splice } from "../../src/include.js";
import { type NoteIndex, crumbs, isNote, landing, noteIndex, projectOf } from "../../src/notes.js";
import { rootOf } from "../../src/page.js";
import { loadPlugins, scan } from "../../src/plugins.js";
import { type RenderResult, render } from "../../src/render.js";
import { type Thread, assetDir } from "../../src/types.js";

const panels = new Map<string, Host>();   // the panel that shows a note or folder, by its URI
const editors = new Map<string, Host>();  // the custom editor of a note, by its URI
const jumps = new Map<string, string>();  // the label that a custom editor about to open starts at
const hosts = new Set<Host>();
const current = () => [...hosts].find((h) => h.panel.active);

// A folder's list goes with one preview in another column. A note clicked in the list is shown there,
// a folder's link in the preview leads to the list, and the list marks the note shown. (By the list;
// a panel that has moved on, from a folder to a note or the other way, does not count.)
const pairs = new Map<Host, Host>();
const noteOf = (list: Host) => { const n = pairs.get(list); return n?.shown()?.list ? undefined : n; };
const listOf = (note: Host) => [...pairs].find(([l, n]) => n === note && l.shown()?.list)?.[0];
function mark(list: Host) {
  const uri = noteOf(list)?.shown()?.uri;
  if (hosts.has(list)) list.panel.webview.postMessage({ type: "beside", href: uri ? urlOf(uri.fsPath) : "" });
}
function pair(list: Host, note: Host) {
  for (const [l, n] of pairs) if (n === note && l !== list) { pairs.delete(l); mark(l); }
  pairs.set(list, note);
  mark(list);
}
/** A column other than this panel's: the next one, else the one before, else a new one. */
function aside(h: Host): vscode.ViewColumn {
  const mine = h.panel.viewColumn, cols = vscode.window.tabGroups.all.map((g) => g.viewColumn).filter((c) => c !== mine).sort((a, b) => a - b);
  return (mine && (cols.find((c) => c > mine) ?? cols.at(-1))) || vscode.ViewColumn.Beside;
}
/** A note clicked in a list. The list keeps the focus, so that one can go through its notes. With
 *  `side` (Cmd+click) the note gets a panel of its own, and the list's preview stays as it is. */
function beside(list: Host, abs: string, hash: string, side?: boolean) {
  const open = panels.get(vscode.Uri.file(abs).toString()) ?? (side ? undefined : noteOf(list));
  const note = open ?? newPanel(list.author, { viewColumn: aside(list), preserveFocus: true });
  open?.panel.reveal(open.panel.viewColumn === list.panel.viewColumn ? aside(list) : undefined, true);
  if (open) open.go(abs, hash); else note.open(abs, hash ? { hash } : undefined, list.shown()?.root);
  if (!side) pair(list, note);
}
const EDITOR = "mdplus.previewEditor";
const revOf = (src: string) => createHash("sha1").update(src).digest("hex").slice(0, 12);
let panelJs = "", script = "";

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

/** "mdplus: Open preview" (`here`: over the text editor, with the focus) and "Open preview to the
 *  side". A note has one panel, which comes to where the command puts it. */
export function openPreview(author: () => string, here = false) {
  const editor = vscode.window.activeTextEditor, doc = editor?.document;
  if (!doc || doc.languageId !== "markdown") return;
  const open = panels.get(doc.uri.toString()), column = editor.viewColumn ?? vscode.ViewColumn.Active;
  // Over the editor, the page cannot ask it where it stands, so it is told.
  const line = here ? editor.visibleRanges[0]?.start.line : undefined;
  if (!open) return newPanel(author, { viewColumn: here ? column : vscode.ViewColumn.Beside, preserveFocus: !here }).show((h) => note(h, doc.uri, doc, undefined, line));
  open.panel.reveal(here ? column : open.panel.viewColumn === column ? vscode.ViewColumn.Beside : undefined, !here);
  if (line !== undefined) open.shown()?.scrollTo?.(line);
}
function newPanel(author: () => string, where: { viewColumn: vscode.ViewColumn; preserveFocus?: boolean }) {
  return host(vscode.window.createWebviewPanel("mdplus.preview", "mdplus", where, { enableScripts: true, retainContextWhenHidden: true, enableFindWidget: true }), author, vscode.ViewColumn.One);
}

/** "mdplus: Open notes": the landing page of a folder (the Explorer's menu gives one), of the
 *  active note's folder, or else of the project. The preview it is asked for from, or that of the
 *  active note, stays: the list opens in another column than a preview's and goes with it. */
export function openNotes(author: () => string, folder?: vscode.Uri) {
  const doc = vscode.window.activeTextEditor?.document, h = folder ? undefined : current(), top = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const dir = folder?.fsPath ?? h?.shown()?.dir ?? (doc?.uri.scheme === "file" && isNote(doc.uri.fsPath) ? path.dirname(doc.uri.fsPath) : top && projectOf(top));
  if (!dir) return vscode.window.showInformationMessage("mdplus: open a note or a folder first.");
  if (h?.shown()?.list) return;
  const from = h ?? (folder || !doc ? undefined : panels.get(doc.uri.toString()));
  const open = panels.get(vscode.Uri.file(dir).toString()) ?? (from && listOf(from));
  const list = open ?? newPanel(author, { viewColumn: h ? aside(h) : vscode.ViewColumn.Active });
  open?.panel.reveal(h && open.panel.viewColumn === h.panel.viewColumn ? aside(h) : undefined);
  if (open) open.go(dir, ""); else list.open(dir, undefined, from?.shown()?.root);
  if (from && !from.custom) pair(list, from);
}
/** "mdplus: Back": the page the panel showed before, where it was left. */
export const back = () => current()?.back();

/** The custom editor: VS Code makes the panel, in the tab where the text editor would be. */
export const previewEditor = (author: () => string): vscode.CustomTextEditorProvider => ({
  resolveCustomTextEditor(document, panel) {
    const key = document.uri.toString(), hash = jumps.get(key);
    jumps.delete(key);
    host(panel, author, vscode.ViewColumn.Beside, true).show((h) => note(h, document.uri, document), hash ? { hash } : undefined);
  },
});

// A panel (or a custom editor's tab) shows one page at a time. The host is what stays when the page
// changes: the webview, its zoom and theme, and how a drawn page gets into it. The page is what is
// shown there, with its listeners and watchers.
interface Page { uri: vscode.Uri; dir: string; title: string; root?: string; list?: true /* a folder's */; draw(): unknown; message(m: any): unknown; scrollTo?(line: number): void; close(): void }
type Place = { hash?: string; y?: number };   // where a page opens: at a label, or where it was left
interface Host {
  panel: vscode.WebviewPanel;
  author: () => string;
  column: vscode.ViewColumn;          // where the text editor opens for a double click when no editor shows the note
  nonce: string;
  custom: boolean;
  allow(dir: string): void;           // images may load from this folder too
  serveFile(abs: string): string;
  head(edit?: { rev: string }): string;   // the page's own scripts
  put(r: RenderResult, rev?: string): void;
  show(make: (h: Host) => Page, at?: Place): void;
  open(abs: string, at?: Place, root?: string): void;    // a note or a folder, in this panel
  go(abs: string, hash: string, side?: boolean): unknown;   // a link to one was clicked
  jump(hash: string): void;
  back(): void;
  shown(): Page | undefined;
}
const urlOf = (f: string) => (path.sep === "\\" ? "/" : "") + f.split(path.sep).map(encodeURIComponent).join("/").replace(/^\/([A-Za-z])%3A/, "/$1:") + (isNote(f) ? "" : "/");
const indexes = new Map<string, NoteIndex>();
const indexOf = (root: string) => { if (!indexes.has(root)) indexes.set(root, noteIndex(root)); return indexes.get(root)!; };

function host(panel: vscode.WebviewPanel, author: () => string, column: vscode.ViewColumn, custom = false): Host {
  const webview = panel.webview, nonce = randomBytes(16).toString("hex");
  panelJs ||= fs.readFileSync(path.join(assetDir(), "panel.js"), "utf8");
  script ||= `${panelJs}\n${fs.readFileSync(path.join(assetDir(), "comments.js"), "utf8")}`;
  // Images load from the note's folder and the workspace; other folders are added when a note uses them.
  const roots = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
  let grown = true, styleKey: string | undefined;
  let picked: Theme | undefined;      // the toggle's choice on this page, kept for when the whole page loads again
  let page: Page | undefined, last = "", at: Place | undefined, visit = 0, scrolled = 0;
  const before: { abs: string; y: number }[] = [];   // the pages Back returns to
  const canGoBack = () => { if (panel.active) vscode.commands.executeCommand("setContext", "mdplus.canGoBack", before.length > 0); };

  const h: Host = {
    panel, author, column, nonce, custom,
    allow(dir) { if (!roots.includes(dir)) { roots.push(dir); grown = true; } },
    serveFile(abs) {
      if (!roots.some((r) => abs.startsWith(r + path.sep))) h.allow(path.dirname(abs));
      return webview.asWebviewUri(vscode.Uri.file(abs)).toString();
    },
    // __mdplusTheme: "vscode" while the page follows VS Code's theme, else the theme it keeps.
    // __mdplusPage: which visit this is and where it starts, so that a full load can tell a new page from this one drawn anew.
    head: (edit) => `${edit ? `window.__mdplusEdit = ${JSON.stringify({ ...edit, author: author() }).replace(/</g, "\\u003c")};\n` : ""}window.__mdplusTheme = "${picked ?? themeSetting()}";\nwindow.__mdplusPage = ${JSON.stringify({ id: visit, ...at }).replace(/</g, "\\u003c")};\n${edit ? script : panelJs}`,
    // The whole page is loaded only at first and when its stylesheets change; otherwise the page swaps its content.
    put(r, rev) {
      const now = `${rev}\n${rootOf(r.html)}`;
      if (!grown && r.styleKey === styleKey && now === last) return;   // a file was saved, and nothing on the page changed
      last = now;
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
    show(make, place) {
      const key = page?.uri.toString();
      page?.close();
      if (key && panels.get(key) === h) panels.delete(key);
      at = place; styleKey = undefined; visit++; scrolled = place?.y ?? 0;
      page = make(h);
      const map = custom ? editors : panels, next = page.uri.toString();
      if (!map.has(next)) map.set(next, h);
      if (!custom) panel.title = page.title;
      canGoBack();
      page.draw();
      for (const [l, n] of pairs) if (n === h) mark(l);
    },
    open(abs, place, from = page?.root) {
      // The project the panel is in stays, so that a folder with a config of its own keeps the way up.
      const dir = isNote(abs) ? path.dirname(abs) : abs, root = from && indexOf(from).reaches(abs) ? from : projectOf(dir);
      h.show((h) => (isNote(abs) ? note(h, vscode.Uri.file(abs), undefined, root) : folder(h, abs, root)), place);
    },
    go(abs, hash, side) {
      const uri = vscode.Uri.file(abs), key = uri.toString(), place = hash ? { hash } : undefined;
      if (key === page?.uri.toString()) return hash && h.jump(hash);
      if (page?.list && isNote(abs)) return beside(h, abs, hash, side);
      const other = panels.get(key), list = isNote(abs) || side ? undefined : listOf(h);
      if (other) { other.panel.reveal(); return hash && other.jump(hash); }
      if (list) { list.panel.reveal(); return list.go(abs, ""); }
      if (custom && isNote(abs) && !side) {
        if (hash) jumps.set(key, hash);
        // An editor that is open already is only brought to the front.
        return vscode.commands.executeCommand("vscode.openWith", uri, EDITOR, { viewColumn: panel.viewColumn, preview: true }).then(() => { if (jumps.delete(key)) editors.get(key)?.jump(hash); });
      }
      if (custom || side) return newPanel(author, { viewColumn: isNote(abs) || side ? panel.viewColumn ?? vscode.ViewColumn.Active : aside(h) }).open(abs, place);
      if (page?.uri.scheme === "file") before.push({ abs: page.uri.fsPath, y: scrolled });
      h.open(abs, place);
    },
    jump: (hash) => { webview.postMessage({ type: "jump", hash }); },
    back() {
      for (let p = before.pop(); p; p = before.pop()) if (fs.existsSync(p.abs)) return h.open(p.abs, { y: p.y });
      canGoBack();
    },
    shown: () => page,
  };

  webview.onDidReceiveMessage((m: any) => {
    if (m.type === "zoom") return saveZoom(+m.zoom);       // a pinch or Ctrl+wheel on the page
    if (m.type === "theme") { picked = m.theme === "dark" ? "dark" : "light"; return; }   // a click on the toggle
    if (m.page !== undefined && m.page !== visit) return;   // sent by the page before this one
    if (m.y !== undefined) scrolled = m.y;
    return page?.message(m);
  });
  const views = panel.onDidChangeViewState(canGoBack);
  const config = vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration("mdplus.preview.zoom")) webview.postMessage({ type: "zoom", zoom: zoomNow() });
    // A new starting theme: the page takes it, in place of what the toggle picked.
    if (e.affectsConfiguration("mdplus.preview.theme")) { picked = undefined; webview.postMessage({ type: "theme", theme: themeSetting() }); }
  });
  panel.onDidDispose(() => {
    for (const map of [panels, editors]) for (const [key, p] of map) if (p === h) map.delete(key);
    hosts.delete(h);
    pairs.delete(h);
    for (const [l, n] of pairs) if (n === h) { pairs.delete(l); mark(l); }
    config.dispose();
    views.dispose();
    page?.close();
  });
  hosts.add(h);
  return h;
}

// Tells of changes in folders on disk.
function watching(changed: (file: string) => void) {
  const watchers = new Map<string, fs.FSWatcher>();
  return {
    add(folder: string) {
      if (watchers.has(folder)) return;
      try { watchers.set(folder, fs.watch(folder, (_ev, name) => { if (name) changed(path.join(folder, name.toString())); })); } catch { /* folder gone */ }
    },
    close() { for (const w of watchers.values()) w.close(); },
  };
}

// The document of a file, when an editor shows it or it has unsaved changes. For any other the file
// on disk is what counts: VS Code may still hold a document for it, but does not always keep it up
// to date, and a change made there would open an unsaved tab.
function live(uri: vscode.Uri): vscode.TextDocument | undefined {
  const key = uri.toString(), doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === key);
  if (!doc || doc.isDirty || uri.scheme !== "file") return doc;
  const inTab = (t: vscode.Tab) => { const i = t.input as any; return [i?.uri, i?.modified, i?.original].some((u) => u?.toString() === key); };
  return vscode.window.visibleTextEditors.some((e) => e.document === doc) || vscode.window.tabGroups.all.some((g) => g.tabs.some(inTab)) ? doc : undefined;
}

// A folder's landing page. It is drawn again when a note in it comes, goes or changes.
function folder(h: Host, dir: string, root: string): Page {
  const index = indexOf(root), inside = (f: string) => f === dir || f.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);
  let gone = false, timer: NodeJS.Timeout | undefined, deps = new Set<string>();
  h.allow(dir);
  const watch = watching((f) => {
    if (!deps.has(f) && !(inside(f) && (isNote(f) || !path.extname(f)))) return;   // no extension: a folder, perhaps
    clearTimeout(timer);
    timer = setTimeout(draw, 80);
  });
  async function draw() {
    try {
      const r = await landing(index, dir, urlOf, { images: "serve", serveFile: h.serveFile, nonce: h.nonce, reload: h.head() });
      if (gone) return;
      deps = new Set(r.deps);
      for (const f of index.folders) if (inside(f)) watch.add(f);
      for (const d of deps) watch.add(path.dirname(d));
      h.put(r);
    } catch (e: any) { vscode.window.setStatusBarMessage(`mdplus: ${e.message}`, 8000); }
  }
  return {
    uri: vscode.Uri.file(dir), dir, root, list: true, title: `Notes ${path.basename(dir) || dir}`, draw,
    message: (m) => { if (m.type === "open") return follow(h, dir, m); if (m.type === "list") return mark(h); },
    close() { gone = true; clearTimeout(timer); watch.close(); },
  };
}

// A link on a page to a local file: a note or folder opens as a page, anything else in VS Code.
function follow(h: Host, dir: string, m: any) {
  const [, link, label] = /^([^?#]*)[^#]*#?(.*)$/s.exec(String(m.href))!;
  const plain = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
  const rel = plain(link).replace(/^\/(?=[A-Za-z]:)/, "");
  if (!rel) return;
  const abs = path.resolve(dir, rel), stat = fs.statSync(abs, { throwIfNoEntry: false });
  if (stat && (stat.isDirectory() || isNote(abs))) return h.go(abs, plain(label), m.side);
  return vscode.commands.executeCommand("vscode.open", vscode.Uri.file(abs));
}

// A note's page: draws it and keeps page and note in step. `doc` is its document, when it was opened
// from one; `start` is the line the page starts at if no editor in view shows the note.
function note(h: Host, uri: vscode.Uri, doc?: vscode.TextDocument, root?: string, start?: number): Page {
  const key = uri.toString(), webview = h.panel.webview;
  const file = uri.scheme === "file" ? uri.fsPath : "", dir = path.dirname(file);
  if (file) { h.allow(dir); root ??= projectOf(dir); }
  const nav = root ? { crumbs: crumbs(root, file, urlOf), file: path.relative(root, file).split(path.sep).join("/") } : undefined;

  // What the page shows (the note with its includes spliced in): the edits it sends are checked against this.
  let shown: { src: string; rev: string; threads: Thread[]; spliced: Spliced } | undefined;
  let files = new Set<string>();      // the included files
  // The files as they stand in their editors, unsaved changes included, else on disk.
  const read = (abs: string) => live(vscode.Uri.file(abs))?.getText() ?? fs.readFileSync(abs, "utf8");
  const text = () => (file ? read(file) : (live(uri) ?? doc)!.getText());
  let gone = false, deps = new Set<string>(), timer: NodeJS.Timeout | undefined, quiet = 0;

  function draw() {
    let r: RenderResult;
    // The page's version (rev) is that of the spliced source, known after the render.
    try { r = render(text(), file, { read, nav, images: "serve", serveFile: h.serveFile, sourceMap: true, nonce: h.nonce, reload: h.head({ rev: "__MDPLUS_REV__" }) }); }
    catch (e: any) { vscode.window.setStatusBarMessage(`mdplus: ${e.message}`, 8000); return; }
    const src = r.spliced.src, rev = revOf(src);
    r.html = r.html.replace("__MDPLUS_REV__", rev);
    deps = new Set(r.deps);
    files = new Set(r.spliced.files.slice(1));
    for (const d of deps) watch.add(path.dirname(d));
    h.put(r, rev);
    shown = { src, rev, threads: r.threads, spliced: r.spliced };
    if (r.pending) pluginsReady().then(() => { if (!gone) draw(); });
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(draw, 50); };

  // The page is drawn again when the note, a file it includes, its config, macros, bibliography or
  // theme changes on disk. (Typing in an editor is followed through its document.)
  const watch = watching((f) => { if (deps.has(f)) later(); });

  // One edit from the page (add, reply, resolve, suggest …), applied through the editor so that undo
  // works and unsaved text is fine; in a file that no editor shows, it is written to disk, as by
  // mdplus serve. Refused unless the note is exactly the text the page shows.
  // "source" only reads: a selection's source, for the Suggest composer.
  async function edit(m: any) {
    const done = (result: object) => webview.postMessage({ type: "done", id: m.id, result });
    try {
      const now = splice(text(), file, read), src = now.src;
      if (!shown || m.edit?.rev !== shown.rev || src !== shown.src) return done({ error: "The note changed since this page was drawn. Try again." });
      const r = applyEdit(src, shown.threads, m.edit, h.author());
      if (m.edit.op === "source") return done({ ok: true, text: r.text });
      // Made on the spliced source, the edit goes to the one file it falls in.
      const c = now.toFile(changeOf(src, r.src));
      if (!c) return done({ error: "This edit would span two files of the note: comment within one file." });
      const target = c.file === file ? live(uri) ?? (file ? undefined : doc) : live(vscode.Uri.file(c.file)), change = new vscode.WorkspaceEdit();
      if (!target) {
        const old = fs.readFileSync(c.file, "utf8");
        fs.writeFileSync(c.file, old.slice(0, c.start) + c.text + old.slice(c.end));
        later();
        return done({ ok: true, exact: r.exact });
      }
      change.replace(target.uri, new vscode.Range(target.positionAt(c.start), target.positionAt(c.end)), c.text);
      quiet = Date.now() + 300;
      return done((await vscode.workspace.applyEdit(change)) ? { ok: true, exact: r.exact } : { error: "VS Code did not apply the edit." });
    } catch (e: any) { return done({ error: e.message }); }
  }

  // Scroll sync. `quiet` keeps a move of the editor that the page asked for from coming back to the page.
  // The page counts lines of the spliced source; an included file's editor scrolls with its own part.
  const editor = (f = file) => vscode.window.visibleTextEditors.find((e) => (f === file ? e.document.uri.toString() === key : e.document.uri.scheme === "file" && e.document.uri.fsPath === f));
  const toPage = (type: string, line: number | undefined, d?: vscode.TextDocument) => {
    if (line === undefined || Date.now() <= quiet) return;
    const at = !d || mine(d) ? shown?.spliced.lineOf(file, line) ?? line : shown?.spliced.lineOf(d.uri.fsPath, line);
    if (at != null) webview.postMessage({ type, line: at });
  };
  // A page line in an editor: its own file's, if that is shown; else the nearest line of the note.
  function fromPage(line: number): { e?: vscode.TextEditor; uri: vscode.Uri; line: number } {
    const sp = shown?.spliced, o = sp?.origin(line), mainLine = (l: number) => ({ e: editor(), uri, line: Math.min(l, (editor()?.document.lineCount ?? text().split("\n").length) - 1) });
    if (!sp) return mainLine(line);
    const e = o && o.file !== file ? editor(o.file) : undefined;
    if (e) return { e, uri: e.document.uri, line: Math.min(o!.line, e.document.lineCount - 1) };
    for (let l = line; l >= 0; l--) { const p = sp.origin(l); if (p?.file === file) return mainLine(p.line); }
    return mainLine(0);
  }
  function message(m: any) {
    if (m.type === "edit") return edit(m);
    if (m.type === "ready") { const line = editor()?.visibleRanges[0]?.start.line ?? start; quiet = 0; start = undefined; return toPage("scroll", line || undefined); }
    if (m.type === "open") return file && follow(h, dir, m);
    // The "go to note" box asks for its list.
    if (m.type === "notes") return root && indexOf(root).list().then((l) => webview.postMessage({ type: "notes", list: l.map((n) => ({ file: n.rel, title: n.text, open: n.open, href: urlOf(n.file) })) }));
    if (m.type !== "scroll" && m.type !== "reveal") return;
    if (m.type === "scroll" && ![file, ...files].some((f) => editor(f))) return;   // no editor to scroll
    const to = fromPage(Math.max(0, m.line | 0)), at = new vscode.Range(to.line, 0, to.line, 0);
    // A double click also selects a word, so by itself it only moves an editor that is in view.
    if (m.type === "reveal" && !m.open && !to.e) return;
    quiet = Date.now() + 300;
    if (m.type === "scroll") return to.e?.revealRange(at, vscode.TextEditorRevealType.AtTop);
    // With Cmd or Ctrl it opens the text it is on in its own file, even one no editor shows yet.
    const o = shown?.spliced.origin(Math.max(0, m.line | 0));
    // It opens next to the page, not over it.
    const side = h.panel.viewColumn === h.column ? vscode.ViewColumn.Beside : h.column;
    const go = m.open && o && o.file !== file ? { uri: vscode.Uri.file(o.file), line: o.line, e: editor(o.file) } : to;
    return vscode.window.showTextDocument(go.uri, { viewColumn: go.e?.viewColumn ?? editor()?.viewColumn ?? side, preserveFocus: true, selection: new vscode.Range(go.line, 0, go.line, 0) });
  }

  const mine = (d: vscode.TextDocument) => d.uri.toString() === key;
  const ours = (d: vscode.TextDocument) => mine(d) || (d.uri.scheme === "file" && files.has(d.uri.fsPath));
  const subs = [
    vscode.workspace.onDidChangeTextDocument((e) => { if (ours(e.document) && e.contentChanges.length) later(); }),
    vscode.workspace.onDidCloseTextDocument((d) => { if (ours(d)) later(); }),   // unsaved changes may have been dropped
    vscode.window.onDidChangeTextEditorVisibleRanges((e) => { if (ours(e.textEditor.document)) toPage("scroll", e.visibleRanges[0]?.start.line, e.textEditor.document); }),
    vscode.window.onDidChangeTextEditorSelection((e) => { if (ours(e.textEditor.document)) toPage("reveal", e.selections[0]?.active.line, e.textEditor.document); }),
  ];
  return {
    uri, dir, root, title: `Preview ${path.basename(uri.path)}`, draw, message,
    scrollTo: (line) => toPage("scroll", line),
    close() {
      gone = true;
      clearTimeout(timer);
      for (const s of subs) s.dispose();
      watch.close();
    },
  };
}
