// Plugins: npm packages in the user's plugins folder that draw fenced blocks (```dot, ```csv).
// A package's "mdplus" field names the languages it claims, so a note that uses none of them loads
// no plugin code. Drawing is sync; a plugin's optional load() runs once, when prepare() finds a
// note that needs it. The core keeps the frame (caption, number, label, comments): structure.ts.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type MarkdownIt from "markdown-it";
import { type Ctx, type Level, type Settings, diag, esc } from "./types.js";

/** The plugin API this mdplus implements; a plugin names the one it was written for. */
export const API = 1;

export interface Block {
  lang: string;
  attrs: Record<string, string>;   // {file=data.csv width=60%}
  classes: string[];               // {.wide}
  line: number;                    // the fence's line in the note (1-based)
  readFile(p: string): string;     // a file from the note's folder, watched for live reload
}
export interface Drawn { svg?: string; html?: string; diags?: { level: Level; message: string; line?: number }[] }
export interface PluginModule {
  load?(): unknown;
  render(src: string, block: Block): Drawn;
  check?(src: string, block: Block): Drawn["diags"];   // a browser plugin's checks, for `mdplus check`
  client?: string[];                                   // scripts (from the package) for pages that use it
}
export interface Plugin {
  name: string; pkg: string; dir: string; main: string; langs: string[]; kind: "fig" | "tab";
  mod?: PluginModule; problem?: string; loading?: Promise<void>;
}

/** The starter plugins' languages, for the hint when a captioned block has nothing to draw it. */
const STARTERS: Record<string, string> = { dot: "graphviz", graphviz: "graphviz", mermaid: "mermaid", csv: "csv" };

export const pluginsDir = () =>
  path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "mdplus", "plugins");

/** "@awni/mdplus-plugin-graphviz" → "graphviz": the name in settings and messages. */
export const shortName = (pkg: string) => pkg.replace(/^@[^/]+\//, "").replace(/^(mdplus-)?plugin-/, "");

/** The npm package of a starter plugin named on the command line (`mdplus plugin add graphviz`), else null. */
export const starterPackage = (name: string) => (Object.values(STARTERS).includes(name) ? `@awni/mdplus-plugin-${name}` : null);

interface Scan { dir: string; all: Plugin[]; byLang: Map<string, Plugin[]>; problems: string[] }
let scanned: Scan | null = null;

/** Reads the manifests of the installed plugins (the dependencies of the folder's package.json). */
/** Forgets what was read, after a plugin was added or removed. */
export function rescan() { scanned = null; }

export function scan(): Scan {
  const dir = pluginsDir();
  if (scanned?.dir === dir) return scanned;
  const s: Scan = { dir, all: [], byLang: new Map(), problems: [] };
  let deps: Record<string, string> = {};
  try { deps = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).dependencies ?? {}; }
  catch (e: any) { if (e.code !== "ENOENT") s.problems.push(`cannot read ${path.join(dir, "package.json")}: ${e.message}`); }
  for (const pkg of Object.keys(deps)) {
    const pdir = path.join(dir, "node_modules", pkg), name = shortName(pkg);
    try {
      const j = JSON.parse(fs.readFileSync(path.join(pdir, "package.json"), "utf8")), m = j.mdplus;
      if (!m || typeof m !== "object") throw new Error(`its package.json has no "mdplus" field`);
      const langs: string[] = (Array.isArray(m.langs) ? m.langs : []).filter((l: any) => typeof l === "string").map((l: string) => l.toLowerCase());
      if (!langs.length) throw new Error(`"mdplus.langs" in its package.json names no languages`);
      const p: Plugin = { name, pkg, dir: pdir, main: path.join(pdir, j.main ?? "index.js"), langs, kind: m.kind === "tab" ? "tab" : "fig" };
      if (m.api !== API) p.problem = `written for plugin API ${m.api ?? "(none)"}, but this mdplus has API ${API}`;
      s.all.push(p);
      for (const l of langs) s.byLang.set(l, [...(s.byLang.get(l) ?? []), p]);
    } catch (e: any) { s.problems.push(`plugin ${name}: ${e.message}`); }
  }
  return (scanned = s);
}

/** Loads the plugins that claim these languages (all installed ones without an argument). */
export function loadPlugins(langs?: Iterable<string>): Promise<void> {
  const s = scan();
  const want = langs ? new Set([...langs].flatMap((l) => s.byLang.get(l.toLowerCase()) ?? [])) : new Set(s.all);
  return Promise.all([...want].map(load)).then(() => {});
}
function load(p: Plugin): Promise<void> {
  if (p.problem) return Promise.resolve();
  return (p.loading ??= (async () => {
    try {
      const m = (await import(pathToFileURL(p.main).href)).default;
      if (typeof m?.render !== "function") throw new Error("its module has no default export with a render() function");
      await m.load?.();
      p.mod = m;
    } catch (e: any) { p.problem = `cannot load: ${e.message}`; }
  })());
}

/** The languages after fence markers anywhere in a note: more than its fenced blocks (fences in
 *  callouts and lists, but also code spans), which at worst loads a plugin the note does not use. */
export function langsIn(src: string): Set<string> {
  const out = new Set<string>();
  for (const m of src.matchAll(/(?:`{3,}|~{3,})[ \t]*([^\s`~{]+)/g)) out.add(m[1].toLowerCase());
  return out;
}

/** Problems with the plugins folder itself (not tied to a language). */
export const pluginProblems = () => scan().problems;

/** A fence's info string: language, then {key=value .class} attributes. */
export function parseInfo(info: string) {
  const lang = (info.trim().split(/\s+/)[0] ?? "").toLowerCase(), attrs: Record<string, string> = {}, classes: string[] = [];
  const braces = /\{([^}]*)\}\s*$/.exec(info)?.[1] ?? "";
  for (const m of braces.matchAll(/([\w-]+)=(?:"([^"]*)"|'([^']*)'|(\S+))|\.([\w-]+)/g)) {
    if (m[5]) classes.push(m[5]);
    else attrs[m[1]] = m[2] ?? m[3] ?? m[4];
  }
  return { lang, attrs, classes };
}

export interface Claim { plugin?: Plugin; problem?: string }
/** Who draws ```lang under these settings: null when no plugin claims it or it is switched off. */
export function claim(lang: string, settings: Settings): Claim | null {
  const all = scan().byLang.get(lang)?.filter((p) => settings.plugins?.[p.name] !== false);
  if (!all?.length) return null;
  if (all.length > 1) return { problem: `\`\`\`${lang} is claimed by more than one plugin (${all.map((p) => p.name).join(", ")})` };
  return all[0].problem ? { problem: `plugin ${all[0].name}: ${all[0].problem}` } : { plugin: all[0] };
}

/** The hint for a captioned block that nothing draws, when a starter plugin would. */
export function missingHint(lang: string): string | null {
  const name = STARTERS[lang];
  if (!name || scan().byLang.has(lang)) return null;
  return `\`\`\`${lang} has a caption but no plugin draws it: mdplus plugin add ${name}`;
}

// Drawings are kept by plugin, language, attributes, folder and source, and stay valid while the
// files the plugin read keep their modification times: a live update redraws only what changed.
const cache = new Map<string, { out: Drawn; files: [string, number][] }>();
const mtime = (f: string) => { try { return fs.statSync(f).mtimeMs; } catch { return -1; } };

/** A block's readFile(): from its file's folder, noted as a dependency (and in `files`, for the cache). */
const reader = (dir: string, deps: Set<string>, files: [string, number][] = []) => (rel: string) => {
  const abs = path.resolve(dir, rel);
  deps.add(abs); files.push([abs, mtime(abs)]);
  try { return fs.readFileSync(abs, "utf8"); }
  catch { throw new Error(`cannot read ${rel}`); }
};

function draw(p: Plugin, src: string, info: string, block: Omit<Block, "readFile">, dir: string, deps: Set<string>): Drawn {
  const key = [p.name, info, dir, src].join("\0"), hit = cache.get(key);
  if (hit && hit.files.every(([f, t]) => mtime(f) === t)) {
    for (const [f] of hit.files) deps.add(f);
    return hit.out;
  }
  const files: [string, number][] = [];
  const out = p.mod!.render(src, { ...block, readFile: reader(dir, deps, files) }) ?? {};
  if (cache.size > 500) cache.clear();
  cache.set(key, { out, files });
  return out;
}

/** Gives an SVG's element ids a prefix, so two drawings on one page cannot clash. */
export function prefixIds(svg: string, pre: string): string {
  const ids = new Set([...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  if (!ids.size) return svg;
  return svg
    .replace(/(\sid=")([^"]+)"/g, (_, a, id) => `${a}${pre}${id}"`)
    .replace(/url\(#([^)]+)\)/g, (m, id) => (ids.has(id) ? `url(#${pre}${id})` : m))
    .replace(/(\s(?:xlink:)?href=")#([^"]+)"/g, (m, a, id) => (ids.has(id) ? `${a}#${pre}${id}"` : m));
}

// After the block parse: each fence learns who draws it (t.meta.draw), before structure.ts looks for
// a caption line after it.
function markFences(state: any) {
  const ctx: Ctx | undefined = state.env?.mdplus;
  if (!ctx) return;
  for (const t of state.tokens) {
    if (t.type !== "fence") continue;
    const info = parseInfo(t.info);
    t.meta = { ...t.meta, ...info };
    if (!info.lang || info.classes.includes("code")) continue;
    const c = claim(info.lang, ctx.settings);
    // VS Code's built-in preview runs no plugin scripts: a browser plugin's blocks are left to it
    // (its own Mermaid draws ```mermaid).
    if (c?.plugin && ctx.fragment && (!c.plugin.mod || c.plugin.mod.client?.length)) continue;
    if (c) t.meta.draw = c;
  }
}

export function pluginsPlugin(md: MarkdownIt) {
  md.core.ruler.after("block", "mdplus_fences", markFences);
  const fence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, o, env, self) => {
    const t = tokens[idx], c: Claim | undefined = t.meta?.draw, ctx: Ctx | undefined = env?.mdplus;
    if (!c || !ctx) return fence(tokens, idx, o, env, self);
    const line = t.map ? t.map[0] + 1 : 1;
    const failed = (message: string) => {
      diag(ctx, "error", `${message}; the block shows as code`, line);
      return `<div class="draw-error">${esc(message)}</div>\n${fence(tokens, idx, o, env, self)}`;
    };
    if (c.problem) return failed(c.problem);
    const p = c.plugin!;
    if (!p.mod) {
      ctx.pending = true;
      diag(ctx, "warning", `plugin ${p.name} was not loaded before rendering (call prepare() first); the block shows as code`, line);
      return fence(tokens, idx, o, env, self);
    }
    let out: Drawn;
    const dir = ctx.dirAt ? ctx.dirAt(line - 1) : ctx.dir, block = { lang: t.meta.lang, attrs: t.meta.attrs, classes: t.meta.classes, line };
    try {
      out = draw(p, t.content, t.info, block, dir, ctx.deps);
      if (ctx.images === "check" && p.mod.check) out = { ...out, diags: [...(out.diags ?? []), ...(p.mod.check(t.content, { ...block, readFile: reader(dir, ctx.deps) }) ?? [])] };
    } catch (e: any) { return failed(`plugin ${p.name}: ${e?.message ?? e}`); }
    let error = "";
    for (const d of out.diags ?? []) {
      const at = d.line ? line + d.line : line;
      if (d.level === "error") { error ||= `plugin ${p.name}: ${d.message}`; diag(ctx, "error", `plugin ${p.name}: ${d.message}`, at); }
      else diag(ctx, "warning", `plugin ${p.name}: ${d.message}`, at);
    }
    if (error) return `<div class="draw-error">${esc(error)}</div>\n${fence(tokens, idx, o, env, self)}`;
    if (typeof out.svg !== "string" && typeof out.html !== "string") return failed(`plugin ${p.name} drew nothing`);
    if (p.mod.client?.length) (ctx.clients ??= new Set()).add(p);
    const body = typeof out.svg === "string" ? prefixIds(out.svg.replace(/^[\s\S]*?(?=<svg[\s>])/, ""), `d${line}-`) : out.html!;
    return `<div class="drawn drawn-${esc(t.meta.lang)}">${body}</div>\n`;
  };
}

// A browser plugin's scripts, each inlined in its own <script> (so one that fails stops no other),
// read once per process. "</script" and "<!--" would end or confuse the element, so are escaped.
const scripts = new Map<string, string>();
export function clientScripts(ps: Iterable<Plugin>): string[] {
  const out: string[] = [];
  for (const p of ps) for (const f of p.mod?.client ?? []) {
    const abs = path.resolve(p.dir, f);
    if (!scripts.has(abs)) {
      let code: string;
      try { code = fs.readFileSync(abs, "utf8"); }
      catch { code = `console.error(${JSON.stringify(`mdplus: plugin ${p.name} cannot read its script ${f}`)});`; }
      scripts.set(abs, code.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--"));
    }
    out.push(scripts.get(abs)!);
  }
  return out;
}
