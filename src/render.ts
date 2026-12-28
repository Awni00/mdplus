// render(): source → HTML page (or a fragment for the VS Code preview), with diagnostics.

import fs from "node:fs";
import path from "node:path";
import { loadBib } from "./bib.js";
import { type Spliced, splice, withoutAllowed } from "./include.js";
import { resolveSettings } from "./config.js";
import { loadMacros } from "./macros.js";
import { markdown } from "./markdown.js";
import { type Nav, aboutOf, page } from "./page.js";
import { langsIn, loadPlugins, pluginProblems } from "./plugins.js";
import { referencesHtml } from "./refs.js";
import type { Ctx, Diag, Settings, Thread } from "./types.js";

export interface RenderOptions {
  config?: string;
  set?: string[];
  images?: Ctx["images"];
  fragment?: boolean;
  serveFile?: (abs: string) => string;
  reload?: string;   // serve: script injected for live reload
  nonce?: string;    // VS Code panel: put on the page's script tags
  sourceMap?: boolean;
  measure?: boolean; // check: warn about display math wider than the column
  nav?: Nav;         // serve, VS Code panel: the way to other notes, and a folder's list (notes.ts)
  read?: (abs: string) => string;   // reads an included file (VS Code: unsaved editor text)
}
export interface RenderResult {
  html: string;
  // For a list of notes, without links (aboutOf): the file's name when there is no title, the
  // subtitle when there is no description; the authors' HTML without what follows in parentheses.
  title: { html: string; text: string };
  desc: { html: string; text: string };
  by: { html: string; text: string };
  diags: Diag[];
  threads: Thread[];  // comment threads, in source order
  deps: string[];
  settings: Settings;
  sources: Map<string, string>;
  config: string | null;
  styleKey: string;  // changes when the page's stylesheets change (serve reloads then)
  spliced: Spliced;  // the source the page was drawn from, includes spliced in; its line maps
  pending: boolean;  // a block's plugin was not loaded yet: draw again once loadPlugins() is done
}

/** Builds the per-render context: settings, macros, bibliography. Shared with VS Code. */
export function makeContext(file: string, src: string, opts: RenderOptions = {}) {
  const res = resolveSettings(file, src, opts);
  const { settings } = res;
  const diags: Diag[] = [...res.diags];
  const m = loadMacros(settings.macros.sty, settings.macros.define);
  diags.push(...m.diags);
  let bib: Ctx["bib"] = null;
  if (settings.bibliography.length) { const b = loadBib(settings.bibliography); bib = b.entries; diags.push(...b.diags); }
  const ctx: Ctx = {
    file, dir: file ? path.dirname(path.resolve(file)) : process.cwd(), settings, macros: m.macros, bib, diags,
    deps: new Set(res.deps), images: opts.images ?? "inline", fragment: !!opts.fragment, sourceMap: opts.sourceMap, measure: opts.measure,
    labels: new Map(), cited: [], toc: [], titleTokens: null, threads: [], serveFile: opts.serveFile,
    mathKey: /\\(g?def|(re)?newcommand|DeclareMathOperator)\b/.test(src) ? undefined : m.key,
  };
  ctx.referencesHtml = () => { ctx.refsPlaced = true; return referencesHtml(ctx); };
  return { ctx, res };
}

/** Loads the plugins a note's fenced blocks need (includes spliced in): await it before render(). */
export async function prepare(src: string, file: string, opts: { read?: (abs: string) => string } = {}): Promise<void> {
  await loadPlugins(langsIn(splice(src, file, opts.read).src));
}

export function render(src: string, file: string, opts: RenderOptions = {}): RenderResult {
  const spliced = splice(src, file, opts.read);
  src = spliced.src;
  const { ctx, res } = makeContext(file, src, opts);
  if (file) ctx.deps.add(path.resolve(file));
  const many = spliced.files.length > 1;
  if (many) {
    for (const f of spliced.files) ctx.deps.add(f);
    ctx.diags.push(...withoutAllowed(spliced.diags, ctx.settings.frontmatter.allow));
    ctx.dirAt = (line) => { const o = spliced.origin(line); return o ? path.dirname(o.file) : ctx.dir; };
  }
  for (const p of pluginProblems()) ctx.diags.push({ level: "warning", message: p });
  const env = { mdplus: ctx };
  const md = markdown();
  let body = md.render(src, env);
  const out = opts.fragment ? { html: body, styleKey: "" } : page(ctx, md, body, env, opts);
  const about = aboutOf(ctx, md, env);
  const at = (d: Diag) => (many && d.file ? 0 : d.line ?? 0);
  ctx.diags.sort((a, b) => at(a) - at(b));
  // Diagnostics name the file and line a problem is in.
  if (many) for (const d of ctx.diags) {
    const o = !d.file && d.line ? spliced.origin(d.line - 1) : null;
    if (o) { d.file = o.file; d.line = o.line + 1; }
  }
  return { html: out.html, ...about, styleKey: out.styleKey, diags: ctx.diags, threads: ctx.threads, deps: [...ctx.deps], settings: ctx.settings, sources: res.sources, config: res.config, spliced, pending: !!ctx.pending };
}

export function renderFile(file: string, opts: RenderOptions = {}): RenderResult {
  return render(fs.readFileSync(file, "utf8"), file, opts);
}
