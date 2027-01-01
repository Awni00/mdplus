// Settings: built-in defaults < nearest config < matching scopes < front matter < --set.
// Objects merge key by key, lists and scalars replace. Every leaf remembers its source.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import YAML from "yaml";
import type { Diag, Settings } from "./types.js";

export const DEFAULTS: Settings = {
  macros: { sty: [], define: {} },
  bibliography: [],
  citations: "author-year",
  theme: { css: [] },
  callouts: {},
  numbering: { sections: false, theorems: "shared" },
  toc: false,
  tooltips: { citations: true, theorems: true, equations: true, figures: true, tables: true, sections: false },
  comments: "show",
  proofs: { fold: "none" },
  plugins: {},
  landing: { intro: ["index.md", "README.md"], include: [], exclude: [] },
  frontmatter: { allow: [] },
  math: { width: "44rem" },
};
const KEYS = ["title", "subtitle", "description", "author", "date", "macros", "bibliography", "citations", "theme", "callouts", "numbering", "toc", "tooltips", "comments", "proofs", "plugins", "landing", "frontmatter", "math"];

type Obj = Record<string, any>;
const isObj = (v: any): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const exists = (p: string) => fs.existsSync(p);

/** Nearest `.mdplus/config.yaml` or `mdplus.yaml` from `dir` up to the git root (or /). */
export function findConfig(dir: string): string | null {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    const a = path.join(d, ".mdplus", "config.yaml"), b = path.join(d, "mdplus.yaml");
    if (exists(a) && exists(b)) throw new Error(`${d} has both .mdplus/config.yaml and mdplus.yaml; keep one`);
    if (exists(a)) return a;
    if (exists(b)) return b;
    if (exists(path.join(d, ".git")) || path.dirname(d) === d) return null;
  }
}

export function userConfig(): string | null {
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  const p = path.join(base, "mdplus", "config.yaml");
  return exists(p) ? p : null;
}

/** Folder that paths in a config are relative to. */
export const configBase = (file: string) =>
  path.basename(path.dirname(file)) === ".mdplus" ? path.dirname(path.dirname(file)) : path.dirname(file);

/** What changes when a file does, also when one with the same time takes its place. */
export const stampOf = (file: string) => { const s = fs.statSync(file); return [s.mtimeMs, s.ctimeMs, s.size, s.ino].join(); };

const yamlCache = new Map<string, { stamp: string; data: Obj }>();
function readYaml(file: string): Obj {
  const stamp = stampOf(file);
  const hit = yamlCache.get(file);
  if (hit && hit.stamp === stamp) return hit.data;
  const data = YAML.parse(fs.readFileSync(file, "utf8")) ?? {};
  if (!isObj(data)) throw new Error(`${file}: expected a mapping at the top level`);
  yamlCache.set(file, { stamp, data });
  return data;
}

export function splitFrontMatter(src: string): { yaml: string | null; lines: number } {
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(src);
  return m ? { yaml: m[1], lines: m[0].split("\n").length - 1 } : { yaml: null, lines: 0 };
}

// Make a layer's paths absolute (relative to `base`) and lists where lists are expected.
function normalise(layer: Obj, base: string): Obj {
  const abs = (p: any) => (typeof p === "string" && !path.isAbsolute(p) ? path.resolve(base, p.replace(/^~(?=\/)/, os.homedir())) : p);
  const list = (v: any) => (v == null ? v : Array.isArray(v) ? v : [v]);
  const out: Obj = { ...layer };
  if (isObj(out.macros)) out.macros = { ...out.macros, sty: list(out.macros.sty)?.map(abs) };
  if (out.macros && out.macros.sty === undefined) delete out.macros.sty;
  if (out.bibliography !== undefined) out.bibliography = list(out.bibliography).map(abs);
  if (isObj(out.theme) && out.theme.css !== undefined) out.theme = { ...out.theme, css: list(out.theme.css).map(abs) };
  if (isObj(out.callouts)) {
    out.callouts = Object.fromEntries(Object.entries(out.callouts).map(([k, v]: [string, any]) =>
      [k.toLowerCase(), isObj(v) && typeof v.icon === "string" && /[/.]/.test(v.icon) ? { ...v, icon: abs(v.icon) } : v]));
  }
  if (isObj(out.landing)) {
    out.landing = { ...out.landing };
    for (const k of ["intro", "include", "exclude"]) if (out.landing[k] !== undefined) out.landing[k] = list(out.landing[k]) ?? [];
    for (const k of ["include", "exclude"]) if (out.landing[k]) out.landing[k] = out.landing[k].map((p: any) => (typeof p === "string" ? abs(p).split(path.sep).join("/") : p));
  }
  if (out.date instanceof Date) out.date = out.date.toISOString().slice(0, 10);
  if (isObj(out.frontmatter) && out.frontmatter.allow !== undefined) out.frontmatter = { ...out.frontmatter, allow: list(out.frontmatter.allow) ?? [] };
  return out;
}

function merge(into: Obj, layer: Obj, source: string, sources: Map<string, string>, prefix = "") {
  for (const [k, v] of Object.entries(layer)) {
    const key = prefix + k;
    if (isObj(v) && isObj(into[k])) merge(into[k], v, source, sources, key + ".");
    else {
      into[k] = isObj(v) ? structuredClone(v) : v;
      for (const s of [...sources.keys()]) if (s.startsWith(key + ".")) sources.delete(s);
      if (isObj(v)) setSources(v, source, sources, key + ".");
      else sources.set(key, source);
    }
  }
}
function setSources(o: Obj, source: string, sources: Map<string, string>, prefix: string) {
  for (const [k, v] of Object.entries(o)) isObj(v) ? setSources(v, source, sources, prefix + k + ".") : sources.set(prefix + k, source);
}

/** Minimal glob: **, *, ?, {a,b}. Matched against a path relative to the config folder. */
export function globToRegExp(glob: string): RegExp {
  let re = "", depth = 0;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") { re += glob[i + 2] === "/" ? "(?:.*/)?" : ".*"; i += glob[i + 2] === "/" ? 2 : 1; }
    else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else if (c === "{") { re += "(?:"; depth++; }
    else if (c === "}" && depth) { re += ")"; depth--; }
    else if (c === "," && depth) re += "|";
    else re += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** `--set a.b=value` → { a: { b: value } } (value parsed as YAML). */
export function parseSet(items: string[]): Obj {
  const out: Obj = {};
  for (const item of items) {
    const eq = item.indexOf("=");
    if (eq < 1) throw new Error(`--set expects key=value, got "${item}"`);
    const keys = item.slice(0, eq).split(".");
    let o = out;
    keys.slice(0, -1).forEach((k) => (o = o[k] ??= {}));
    o[keys[keys.length - 1]] = YAML.parse(item.slice(eq + 1));
  }
  return out;
}

/** A length in rem or px, in px (1rem is the browser's 16px); null when it is not one. */
export function lengthPx(v: unknown): number | null {
  const m = typeof v === "string" ? /^(\d*\.?\d+)(rem|px)$/.exec(v.trim()) : null;
  const n = m ? parseFloat(m[1]) * (m[2] === "rem" ? 16 : 1) : 0;
  return n > 0 ? n : null;
}

export interface Resolved { settings: Settings; sources: Map<string, string>; config: string | null; diags: Diag[]; deps: string[] }

export function resolveSettings(file: string, src: string, opts: { config?: string; set?: string[] } = {}): Resolved {
  const diags: Diag[] = [];
  const sources = new Map<string, string>();
  const settings: Obj = structuredClone(DEFAULTS);
  setSources(settings, "default", sources, "");
  const noteDir = file ? path.dirname(path.resolve(file)) : process.cwd();
  const check = (layer: Obj, where: string) => {
    for (const k of Object.keys(layer)) if (!KEYS.includes(k) && k !== "scopes") diags.push({ level: "warning", message: `unknown setting "${k}" in ${where}` });
  };

  let config: string | null = null;
  try { config = opts.config ? path.resolve(opts.config) : findConfig(noteDir) ?? userConfig(); }
  catch (e: any) { diags.push({ level: "error", message: e.message }); }
  if (config) {
    try {
      const data = readYaml(config), base = configBase(config);
      const { scopes, ...rest } = data;
      check(rest, config);
      merge(settings, normalise(rest, base), config, sources);
      const rel = path.relative(base, path.resolve(file || noteDir)).split(path.sep).join("/");
      (Array.isArray(scopes) ? scopes : []).forEach((s: Obj, i: number) => {
        const { paths, ...scoped } = s ?? {};
        const globs: string[] = Array.isArray(paths) ? paths : [paths];
        if (globs.some((g) => typeof g === "string" && globToRegExp(g).test(rel))) {
          check(scoped, `${config} scope ${i + 1}`);
          merge(settings, normalise(scoped, base), `${config} (scope ${globs.join(", ")})`, sources);
        }
      });
    } catch (e: any) { diags.push({ level: "error", message: `${config}: ${e.message}` }); }
  }

  const fm = splitFrontMatter(src).yaml;
  if (fm !== null) {
    try {
      const data = YAML.parse(fm) ?? {};
      if (!isObj(data)) throw new Error("expected a mapping");
      // Keys the config declares (frontmatter.allow) are a project's own metadata: no warning, and
      // they are not settings. A note cannot declare its own, or a typo could allow itself.
      const allow: any = settings.frontmatter?.allow;
      for (const k of Array.isArray(allow) ? allow : []) if (!KEYS.includes(k)) delete data[k];
      check(data, "front matter");
      if (data.landing !== undefined) {
        diags.push({ level: "warning", message: `"landing" has no effect in front matter: it is for a folder's page and belongs in the config` });
        delete data.landing;
      }
      if (data.frontmatter !== undefined) {
        diags.push({ level: "warning", message: `"frontmatter" has no effect in front matter: the keys a project allows belong in the config` });
        delete data.frontmatter;
      }
      merge(settings, normalise(data, noteDir), "front matter", sources);
    } catch (e: any) { diags.push({ level: "error", message: `front matter: ${e.message}`, line: 1 }); }
  }
  if (opts.set?.length) {
    try { merge(settings, normalise(parseSet(opts.set), process.cwd()), "--set", sources); }
    catch (e: any) { diags.push({ level: "error", message: e.message }); }
  }
  const s = settings as Settings;
  if (!["author-year", "numbered"].includes(s.citations)) diags.push({ level: "error", message: `citations must be author-year or numbered, not "${s.citations}"` });
  if (!["show", "hide"].includes(s.comments)) diags.push({ level: "error", message: `comments must be show or hide, not ${JSON.stringify(s.comments)}` });
  if (!isObj(s.tooltips)) diags.push({ level: "error", message: `tooltips must be a mapping such as { figures: false }, not ${JSON.stringify(s.tooltips)}` });
  else for (const [k, v] of Object.entries(s.tooltips)) {
    if (!(k in DEFAULTS.tooltips)) diags.push({ level: "warning", message: `unknown setting "tooltips.${k}" (known: ${Object.keys(DEFAULTS.tooltips).join(", ")})` });
    else if (typeof v !== "boolean") diags.push({ level: "error", message: `tooltips.${k} must be true or false, not ${JSON.stringify(v)}` });
  }
  if (!isObj(s.proofs)) diags.push({ level: "error", message: `proofs must be a mapping such as { fold: closed }, not ${JSON.stringify(s.proofs)}` });
  else {
    for (const k of Object.keys(s.proofs)) if (!(k in DEFAULTS.proofs)) diags.push({ level: "warning", message: `unknown setting "proofs.${k}" (known: ${Object.keys(DEFAULTS.proofs).join(", ")})` });
    if (!["none", "open", "closed"].includes(s.proofs.fold)) diags.push({ level: "error", message: `proofs.fold must be none, open or closed, not ${JSON.stringify(s.proofs.fold)}` });
  }
  if (!isObj(s.plugins)) diags.push({ level: "error", message: `plugins must be a mapping such as { graphviz: false }, not ${JSON.stringify(s.plugins)}` });
  else for (const [k, v] of Object.entries(s.plugins))
    if (typeof v !== "boolean") diags.push({ level: "error", message: `plugins.${k} must be true or false, not ${JSON.stringify(v)}` });
  if (!isObj(s.landing)) {
    diags.push({ level: "error", message: `landing must be a mapping such as { intro: [index.md] }, not ${JSON.stringify(s.landing)}` });
    s.landing = structuredClone(DEFAULTS.landing);
  }
  for (const [k, v] of Object.entries(s.landing) as [keyof Settings["landing"], any][]) {
    if (!(k in DEFAULTS.landing)) { diags.push({ level: "warning", message: `unknown setting "landing.${k}" (known: ${Object.keys(DEFAULTS.landing).join(", ")})` }); continue; }
    const bad = v.filter((x: any) => typeof x !== "string" || (k === "intro" && /[/\\]/.test(x)));
    if (!bad.length) continue;
    diags.push({ level: "error", message: `landing.${k} must be a list of ${k === "intro" ? "file names, without folders" : "patterns"}, not ${JSON.stringify(bad[0])}` });
    s.landing[k] = v.filter((x: any) => !bad.includes(x));
  }
  if (!isObj(s.frontmatter)) {
    diags.push({ level: "error", message: `frontmatter must be a mapping such as { allow: [status] }, not ${JSON.stringify(s.frontmatter)}` });
    s.frontmatter = structuredClone(DEFAULTS.frontmatter);
  } else {
    for (const k of Object.keys(s.frontmatter)) if (!(k in DEFAULTS.frontmatter)) diags.push({ level: "warning", message: `unknown setting "frontmatter.${k}" (known: ${Object.keys(DEFAULTS.frontmatter).join(", ")})` });
    const bad = Array.isArray(s.frontmatter.allow) ? s.frontmatter.allow.find((x: any) => typeof x !== "string") : s.frontmatter.allow;
    if (bad !== undefined) {
      diags.push({ level: "error", message: `frontmatter.allow must be a list of front-matter keys, not ${JSON.stringify(bad)}` });
      s.frontmatter.allow = Array.isArray(s.frontmatter.allow) ? s.frontmatter.allow.filter((x: any) => typeof x === "string") : [];
    }
  }
  if (!isObj(s.math)) {
    diags.push({ level: "error", message: `math must be a mapping such as { width: 44rem }, not ${JSON.stringify(s.math)}` });
    s.math = structuredClone(DEFAULTS.math);
  } else {
    for (const k of Object.keys(s.math)) if (!(k in DEFAULTS.math)) diags.push({ level: "warning", message: `unknown setting "math.${k}" (known: ${Object.keys(DEFAULTS.math).join(", ")})` });
    if (s.math.width !== false && lengthPx(s.math.width) === null) {
      diags.push({ level: "error", message: `math.width must be a length in rem or px such as 44rem, or false, not ${JSON.stringify(s.math.width)}` });
      s.math.width = DEFAULTS.math.width;
    }
  }
  const deps = [...s.macros.sty, ...s.bibliography, ...s.theme.css];
  if (config) deps.push(config);
  return { settings: s, sources, config, diags, deps };
}
