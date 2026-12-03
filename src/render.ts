// render(): source → HTML page (or a fragment for the VS Code preview), with diagnostics.

import fs from "node:fs";
import path from "node:path";
import { loadBib } from "./bib.js";
import { resolveSettings } from "./config.js";
import { loadMacros } from "./macros.js";
import { markdown } from "./markdown.js";
import { page } from "./page.js";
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
}
export interface RenderResult {
  html: string;
  diags: Diag[];
  threads: Thread[];  // comment threads, in source order
  deps: string[];
  settings: Settings;
  sources: Map<string, string>;
  config: string | null;
  styleKey: string;  // changes when the page's stylesheets change (serve reloads then)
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
    deps: new Set(res.deps), images: opts.images ?? "inline", fragment: !!opts.fragment, sourceMap: opts.sourceMap,
    labels: new Map(), cited: [], toc: [], titleTokens: null, threads: [], serveFile: opts.serveFile,
    mathKey: /\\(g?def|(re)?newcommand|DeclareMathOperator)\b/.test(src) ? undefined : m.key,
  };
  ctx.referencesHtml = () => { ctx.refsPlaced = true; return referencesHtml(ctx); };
  return { ctx, res };
}

export function render(src: string, file: string, opts: RenderOptions = {}): RenderResult {
  const { ctx, res } = makeContext(file, src, opts);
  if (file) ctx.deps.add(path.resolve(file));
  const env = { mdplus: ctx };
  const md = markdown();
  let body = md.render(src, env);
  const out = opts.fragment ? { html: body, styleKey: "" } : page(ctx, md, body, env, opts.reload, opts.nonce);
  ctx.diags.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  return { html: out.html, styleKey: out.styleKey, diags: ctx.diags, threads: ctx.threads, deps: [...ctx.deps], settings: ctx.settings, sources: res.sources, config: res.config };
}

export function renderFile(file: string, opts: RenderOptions = {}): RenderResult {
  return render(fs.readFileSync(file, "utf8"), file, opts);
}
