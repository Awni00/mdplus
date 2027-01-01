// The notes of a folder: which files they are, the list of them (title, last edit, open threads),
// and a folder's landing page: its introduction (index.md or README.md, setting landing.intro) with
// the list below. Used by serve and the VS Code panel; render never looks beyond its note.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { configBase, findConfig, globToRegExp, resolveSettings } from "./config.js";
import { splice } from "./include.js";
import type { Nav } from "./page.js";
import { scan } from "./plugins.js";
import { type RenderOptions, type RenderResult, prepare, render } from "./render.js";
import { esc } from "./types.js";

export const isNote = (f: string) => /\.(md|markdown)$/i.test(f);
const skipped = (name: string) => name.startsWith(".") || name === "node_modules";
const posix = (p: string) => p.split(path.sep).join("/");
const within = (dir: string, f: string) => f === dir || f.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

function mdFiles(target: string): string[] {
  if (!fs.statSync(target).isDirectory()) return [target];
  return fs.readdirSync(target, { withFileTypes: true }).filter((e) => !skipped(e.name))
    .flatMap((e) => (e.isDirectory() ? mdFiles(path.join(target, e.name)) : isNote(e.name) ? [path.join(target, e.name)] : []));
}

// A file that another one includes is part of that note, not one of its own (unless it includes
// that one too: a cycle).
function tops(all: string[]): string[] {
  const inc = new Map<string, Set<string>>();
  for (const f of all) {
    const src = fs.readFileSync(f, "utf8");
    if (src.includes("{.include}")) inc.set(f, new Set(splice(src, f).files.slice(1)));
  }
  return all.filter((f) => ![...inc].some(([g, files]) => g !== f && files.has(f) && !inc.get(f)?.has(g)));
}

/** The notes among the files and folders given (check, comments). */
export const notesIn = (targets: string[]) => tops([...new Set(targets.flatMap(mdFiles).map((f) => path.resolve(f)))]);

type Options = Pick<RenderOptions, "config" | "set">;
const landingOf = (dir: string, opts: Options) => resolveSettings(path.join(dir, "index.md"), "", opts).settings.landing;
// A pattern names files, or a folder with all that is in it.
function matcher(globs: string[]) {
  const res = globs.flatMap((g) => [globToRegExp(g), globToRegExp(`${g.replace(/\/+$/, "")}/**`)]);
  return (f: string) => res.some((r) => r.test(posix(f)));
}
// What a list under `root` can hold. Below a folder starting with a dot (or node_modules), only what
// a pattern of landing.include that names this folder matches: * and ** do not stand for one.
function scope(root: string, opts: Options) {
  const { include, exclude } = landingOf(root, opts);
  const globs = include.map((g) => ({ named: `${g.replace(/[*?{].*$/s, "").replace(/\/+$/, "")}/`, match: matcher([g]) }));
  const hidden = (p: string) => { const parts = path.relative(root, p).split(path.sep), i = parts.map(skipped).lastIndexOf(true); return i < 0 ? "" : `${posix(path.join(root, ...parts.slice(0, i + 1)))}/`; };
  return {
    folder(d: string) { const h = hidden(d); return !h || globs.some((g) => g.named.startsWith(h)); },
    file(f: string) { const h = hidden(f); return !h || globs.some((g) => g.named.startsWith(h) && g.match(f)); },
    dropped: matcher(exclude),
  };
}

/** The folder whose notes belong with those of `dir`: that of the config that applies there, else
 *  the git root, else `dir` itself (also when a stray config would make it the home folder). Below
 *  a folder that a list leaves out (.tasks/), it is that folder. */
export function projectOf(dir: string, opts: Options = {}): string {
  let c: string | null = null, top = dir;
  try { c = opts.config ? path.resolve(opts.config) : findConfig(dir); } catch { /* two configs in one folder: the render reports it */ }
  const sane = (d: string) => within(d, dir) && !within(d, os.homedir());
  if (c && sane(configBase(c))) top = configBase(c);
  else for (let d = dir; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, ".git"))) { if (sane(d)) top = d; break; }
    if (path.dirname(d) === d) break;
  }
  const parts = path.relative(top, dir).split(path.sep), i = parts.map(skipped).lastIndexOf(true);
  return i < 0 || scope(top, opts).file(path.join(dir, "-")) ? top : path.join(top, ...parts.slice(0, i + 1));
}

/** A note in the list. `title` is HTML without links, `text` the same as plain text; `open` counts
 *  comment threads, not their replies. */
export interface Note extends Pick<RenderResult, "desc" | "by"> { file: string; rel: string; title: string; text: string; ms: number; open: number }
interface Known { note: Note; stamps: Map<string, number> }

/** The notes under `root`; of the home folder, or one above it, only those directly in it unless
 *  `whole` (a note there would otherwise have the whole disk listed). Nothing is read before the first list(); after that a note is drawn again
 *  only when it, or a file it depends on, has changed. */
export function noteIndex(root: string, opts: Options = {}, whole = false) {
  const flat = !whole && within(root, os.homedir());
  let known = new Map<string, Known>(), last: Promise<unknown> = Promise.resolve();
  const folders = new Set<string>();

  function walk(excluded = false): string[] {
    const can = scope(root, opts), out: string[] = [];
    folders.clear();
    (function dir(d: string) {
      folders.add(d);
      let entries: fs.Dirent[];
      try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) { if (!flat && can.folder(f)) dir(f); }
        else if (isNote(e.name) && can.file(f) && (excluded || !can.dropped(f))) out.push(f);
      }
    })(root);
    return out;
  }

  async function run(): Promise<Note[]> {
    const next = new Map<string, Known>(), stamp = new Map<string, number>();
    const at = (f: string) => { if (!stamp.has(f)) stamp.set(f, fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0); return stamp.get(f)!; };
    let t = performance.now();
    for (const f of tops(walk())) {
      const k = known.get(f);
      if (k && [...k.stamps].every(([d, ms]) => at(d) === ms)) { next.set(f, k); continue; }
      try { next.set(f, { ...draw(f, at) }); } catch { continue; }   // gone since, or not readable
      // A first list can take a while: whatever else the process does goes on in between.
      if (performance.now() - t > 20) { await new Promise((ok) => setImmediate(ok)); t = performance.now(); }
    }
    known = next;
    return [...next.values()].map((k) => k.note);
  }
  // As mdplus comments: hidden comments and those in the title count. Plugins' blocks are not drawn, as only the title and threads are used.
  function draw(f: string, at: (f: string) => number): Known {
    const set = [...(opts.set ?? []), "comments=show", ...scan().all.map((p) => `plugins.${p.name}=false`)];
    const r = render(fs.readFileSync(f, "utf8"), f, { ...opts, set, images: "check", fragment: true });
    return { note: { file: f, rel: posix(path.relative(root, f)), title: r.title.html, text: r.title.text, desc: r.desc, by: r.by, ms: at(f), open: r.threads.length }, stamps: new Map(r.deps.map((d) => [d, at(d)])) };
  }
  return {
    root, folders,
    list(): Promise<Note[]> { const p = last.then(run); last = p.catch(() => {}); return p; },
    /** Every note that can be reached: also files that others include, and what landing.exclude leaves out. */
    files: () => walk(true),
    /** Whether a list could hold a note or folder (landing.exclude aside: a link may lead there). */
    reaches(f: string): boolean { const can = scope(root, opts); return within(root, f) && !(flat && f !== root && path.dirname(f) !== root) && (isNote(f) ? can.file(f) : can.folder(f)); },
  };
}
export type NoteIndex = ReturnType<typeof noteIndex>;

/** The way to a note or folder: a link to the landing page of each folder above it, from the root. */
export function crumbs(root: string, target: string, urlOf: (dir: string) => string): Nav["crumbs"] {
  const out: Nav["crumbs"] = [];
  for (let d = path.dirname(target); within(root, d); d = path.dirname(d)) {
    out.unshift({ name: path.basename(d) || d, href: urlOf(d) });
    if (d === root || path.dirname(d) === d) break;
  }
  return out;
}

const bubble = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3h11v7.5H7L4 13v-2.5H2.5z"/></svg>`;
const arrow = `<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2l4 4-4 4"/></svg>`;
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const byText = (a: Note, b: Note) => a.text.localeCompare(b.text) || a.rel.localeCompare(b.rel);

// One line, or with Details on (nav.css) an entry: title, description, then authors, date and comments.
function row(n: Note, base: string, urlOf: (f: string) => string): string {
  const dir = path.posix.dirname(n.rel.slice(base.length)).replace(/^\.$/, ""), sub = dir.split("/").slice(1).join("/");
  const d = new Date(n.ms), year = d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" as const };
  const open = n.open ? ` title="${count(n.open, "open comment thread")}">${bubble}${n.open}` : ">";
  return `<li class="note" data-ms="${n.ms}" data-open="${n.open}" data-q="${esc(`${n.text} ${n.rel}`.toLowerCase())}" data-info="${esc(`${n.desc.text} ${n.by.text}`.toLowerCase())}"><a href="${esc(urlOf(n.file))}" title="${esc(n.rel)}">` +
    `${sub ? `<span class="n-sub">${esc(sub)} / </span>` : ""}${dir ? `<span class="n-dir">${esc(dir)} / </span>` : ""}<span class="n-title">${n.title}</span></a>` +
    (n.desc.html && `<p class="n-desc">${n.desc.html}</p>`) + `<p class="n-meta">${n.by.html && `<span class="n-by" title="${esc(n.by.text)}">${n.by.html}</span>`}` +
    `<time datetime="${d.toISOString()}">${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...year })}</time><span class="n-open"${open}</span></p></li>`;
}

/** A folder's landing page: render() of its introduction (or of nothing), with the list after it. */
export async function landing(index: NoteIndex, dir: string, urlOf: (f: string) => string, opts: RenderOptions = {}): Promise<RenderResult> {
  const all = await index.list(), base = dir === index.root ? "" : `${posix(path.relative(index.root, dir))}/`;
  const { intro: names } = landingOf(dir, opts);
  let files: string[] = [];
  try { files = fs.readdirSync(dir); } catch { /* gone: an empty list */ }
  const found = names.map((n) => files.find((f) => f === n) ?? files.find((f) => f.toLowerCase() === n.toLowerCase())).find(Boolean);
  const intro = found && path.join(dir, found), src = intro ? fs.readFileSync(intro, "utf8") : "";
  const notes = all.filter((n) => n.rel.startsWith(base) && n.file !== intro).sort(byText);

  // By folder: the notes directly here, together with those that are alone in theirs; then each folder.
  const groups = new Map<string, Note[]>();
  for (const n of notes) { const rest = n.rel.slice(base.length), top = rest.includes("/") ? rest.slice(0, rest.indexOf("/")) : ""; groups.set(top, [...(groups.get(top) ?? []), n]); }
  const here = [...groups].filter(([top, g]) => !top || g.length === 1).flatMap(([, g]) => g).sort(byText);
  const rows = (g: Note[]) => `<ol>${g.map((n) => row(n, base, urlOf)).join("\n")}</ol>`;
  const sub = (n: Note) => path.posix.dirname(n.rel);
  // A folder folds from its arrow (nav.js); folded, its heading says how many open threads are in it.
  const threadsIn = (g: Note[]) => g.reduce((s, n) => s + n.open, 0), folded = (n: number) => (n ? ` <span class="n-open" title="${count(n, "open comment thread")}">${bubble}${n}</span>` : "");
  const sections = [...groups].filter(([top, g]) => top && g.length > 1).sort(([a], [b]) => a.localeCompare(b)).map(([top, g]) =>
    `<section data-name="${esc(top)}"><h2><button class="n-fold" type="button" aria-expanded="true" aria-label="Notes in ${esc(top)}">${arrow}</button><a href="${esc(urlOf(path.join(dir, top)))}">${esc(top)}</a> <span>${g.length}</span>${folded(threadsIn(g))}</h2>${rows(g.sort((a, b) => sub(a).localeCompare(sub(b)) || byText(a, b)))}</section>`);
  const list = notes.length ? `<div class="n-groups">${here.length ? `<section>${rows(here)}</section>` : ""}${sections.join("\n")}</div><ol class="n-flat" hidden></ol><p class="n-none" hidden>No notes match.</p>` : `<p class="n-none">No notes in this folder.</p>`;

  const threads = threadsIn(notes), own = all.find((n) => n.file === intro)?.open ?? 0;
  const nav: Nav = {
    crumbs: crumbs(index.root, dir, urlOf),
    landing: { name: path.basename(dir) || dir, list, about: `${count(notes.length, "note")}${threads ? ` · ${count(threads, "open thread")}` : ""}`, dir,
      intro: intro ? { name: found!, href: urlOf(intro), about: own ? ` · ${count(own, "open thread")}` : "" } : undefined },
  };
  const file = intro ?? path.join(dir, "index.md");
  await prepare(src, file);
  const r = render(src, file, { ...opts, set: [...(opts.set ?? []), "comments=hide", "toc=false"], nav });
  return intro ? r : { ...r, deps: r.deps.filter((d) => d !== file) };
}
