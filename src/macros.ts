// LaTeX .sty → KaTeX macros. Simple definitions become plain macros; definitions with
// optional arguments (\newcommand[n][default], \DeclarePairedDelimiter(X), xparse
// \NewDocumentCommand) become chains of \gdef's built on KaTeX's \@ifnextchar and \@ifstar.
// An optional argument travels as one parameter {FLAG}{VALUE}, FLAG being \@firstoftwo
// (present) or \@secondoftwo (absent), so \IfValueTF{#k} becomes \@firstoftwo#k and a plain
// use of #k becomes \@secondoftwo#k.

import fs from "node:fs";
import path from "node:path";
import katex from "katex";
import type { Diag } from "./types.js";

// Shims for TeX primitives KaTeX lacks, plus the brace test used by xparse g arguments.
const BASE: Record<string, any> = {
  "\\nonscript": "",
  "\\z@": "0pt",
  "\\@empty": "",
  "\\mdp@ifbrace": (ctx: any) => {
    const [yes, no] = ctx.consumeArgs(2);
    ctx.consumeSpaces();
    return { tokens: ctx.future().text === "{" ? yes : no, numArgs: 0 };
  },
};

function readGroup(s: string, i: number): [string, number] | null {
  if (s[i] !== "{") return null;
  for (let j = i, depth = 0; j < s.length; j++) {
    if (s[j] === "\\") { j++; continue; }
    if (s[j] === "{") depth++;
    else if (s[j] === "}" && --depth === 0) return [s.slice(i + 1, j), j + 1];
  }
  return null;
}
const skipWs = (s: string, i: number) => { while (/\s/.test(s[i] ?? "")) i++; return i; };
function readBracket(s: string, i: number): [string, number] | null {
  if (s[i] !== "[") return null;
  for (let j = i + 1, depth = 0; j < s.length; j++) {
    if (s[j] === "{") depth++; else if (s[j] === "}") depth--;
    else if (s[j] === "]" && depth === 0) return [s.slice(i + 1, j), j + 1];
  }
  return null;
}
function readName(s: string, i: number): [string, number] | null {
  if (s[i] === "{") { const g = readGroup(s, i); return g && [g[0].trim(), g[1]]; }
  const m = /^\\(?:[A-Za-z@]+|.)/.exec(s.slice(i));
  return m && [m[0], i + m[0].length];
}

const params = (n: number, from = 1) => Array.from({ length: n }, (_, j) => `#${j + from}`).join("");
const braced = (n: number) => Array.from({ length: n }, (_, j) => `{#${j + 1}}`).join("");

/** \newcommand\name[n][default]{body} */
function newcommand(name: string, n: number, def: string | null, body: string): string[] | string {
  if (def === null) return n === 0 ? body : [`\\gdef${name}${params(n)}{${body}}`];
  return [
    `\\gdef${name}{\\@ifnextchar[{${name}@mdp@o}{${name}@mdp@o[${def}]}}`,
    `\\gdef${name}@mdp@o[#1]${params(n - 1, 2)}{${body}}`,
  ];
}

/** \DeclarePairedDelimiter(X): plain, * (auto-size) and [\big] forms; \delimsize in X bodies. */
function pairedDelimiter(name: string, n: number, open: string, close: string, body: string | null): string[] {
  const b = body ?? "#1";
  const shift = (s: string) => s.replace(/#(\d)/g, (_, d) => `#${+d + 1}`);
  return [
    `\\gdef${name}{\\@ifstar{${name}@mdp@s}{\\@ifnextchar[{${name}@mdp@z}{${name}@mdp@z[]}}}`,
    `\\gdef${name}@mdp@s${params(n)}{\\left${open} ${b.replace(/\\delimsize(?![A-Za-z])/g, "\\middle")} \\right${close}}`,
    `\\gdef${name}@mdp@z[#1]${params(n, 2)}{\\mathopen{#1${open}} ${shift(b).replace(/\\delimsize(?![A-Za-z])/g, "#1")} \\mathclose{#1${close}}}`,
  ];
}

interface Arg { type: "m" | "s" | "t" | "opt" | "g"; open?: string; close?: string; def?: string | null }

function parseSpec(spec: string): Arg[] | string {
  const args: Arg[] = [];
  let i = 0;
  const s = spec.replace(/\s+/g, "");
  while (i < s.length) {
    const c = s[i++];
    if (c === "m") args.push({ type: "m" });
    else if (c === "s") args.push({ type: "s" });
    else if (c === "t") args.push({ type: "t", open: s[i++] });
    else if (c === "o" || c === "O") {
      let def: string | null = null;
      if (c === "O") { const g = readGroup(s, i); if (!g) return "O without default"; def = g[0]; i = g[1]; }
      args.push({ type: "opt", open: "[", close: "]", def });
    } else if (c === "d" || c === "D") {
      const open = s[i++], close = s[i++];
      let def: string | null = null;
      if (c === "D") { const g = readGroup(s, i); if (!g) return "D without default"; def = g[0]; i = g[1]; }
      args.push({ type: "opt", open, close, def });
    } else if (c === "e") {
      const g = readGroup(s, i);
      if (!g || g[0].length !== 1) return "e{...} with more than one embellishment";
      args.push({ type: "opt", open: g[0], close: "", def: null });
      i = g[1];
    } else if (c === "g" || c === "G") {
      let def: string | null = null;
      if (c === "G") { const g = readGroup(s, i); if (!g) return "G without default"; def = g[0]; i = g[1]; }
      args.push({ type: "g", def });
    } else return `argument type "${c}"`;
  }
  return args.length > 9 ? "more than 9 arguments" : args;
}

/** xparse \NewDocumentCommand → one \gdef per argument, then the body. */
function documentCommand(name: string, spec: string, body: string): string[] | string {
  const args = parseSpec(spec);
  if (typeof args === "string") return `unsupported xparse ${args}`;
  // Control-sequence names are letters and @ only, so stages are lettered: \foo@mdp@a, @b, ...
  const stage = (i: number) => (i === 0 ? name : `${name}@mdp@${String.fromCharCode(96 + i)}`);
  const out: string[] = [];
  args.forEach((a, i) => {
    const cur = stage(i), next = stage(i + 1), have = params(i), pass = braced(i), k = i + 1;
    const take = (v: string) => `${next}${pass}{${v}}`;
    const absent = a.def != null ? `{\\@firstoftwo}{${a.def}}` : `{\\@secondoftwo}{}`;
    if (a.type === "m") out.push(`\\gdef${cur}${have}#${k}{${take(`#${k}`)}}`);
    else if (a.type === "s") out.push(`\\gdef${cur}${have}{\\@ifstar{${take("\\@firstoftwo")}}{${take("\\@secondoftwo")}}}`);
    else if (a.type === "t") {
      out.push(`\\gdef${cur}${have}{\\@ifnextchar${a.open}{${cur}@y${pass}}{${take("\\@secondoftwo")}}}`);
      out.push(`\\gdef${cur}@y${have}${a.open}{${take("\\@firstoftwo")}}`);
    } else if (a.type === "opt") {
      out.push(`\\gdef${cur}${have}{\\@ifnextchar${a.open}{${cur}@y${pass}}{${take(absent)}}}`);
      out.push(`\\gdef${cur}@y${have}${a.open}#${k}${a.close}{${take(`{\\@firstoftwo}{#${k}}`)}}`);
    } else {
      out.push(`\\gdef${cur}${have}{\\mdp@ifbrace{${cur}@y${pass}}{${take(absent)}}}`);
      out.push(`\\gdef${cur}@y${have}#${k}{${take(`{\\@firstoftwo}{#${k}}`)}}`);
    }
  });
  // Rewrite the body: \IfValueT{#k}{X} → \mdp@T{SWITCH}{X}, where SWITCH selects the then or
  // else branch. Conditionals are marked with \u0001 so the value rewrite below skips them.
  let b = body.replace(/\\If(No)?(Value|Boolean)(TF|T|F)\s*\{\s*#(\d)\s*\}/g, (_, no, kind, form, d) => {
    const a = args[+d - 1];
    const sw = kind === "Boolean" || a?.type === "s" || a?.type === "t" ? `\u0001${d}` : `\\@firstoftwo\u0001${d}`;
    const helper = no ? { T: "F", F: "T", TF: "NTF" }[form as "T"] : form;
    return `\\mdp@${helper}{${sw}}`;
  });
  b = b.replace(/#(\d)/g, (m, d) => (args[+d - 1]?.type === "opt" || args[+d - 1]?.type === "g" ? `\\@secondoftwo#${d}` : m));
  b = b.replace(/\u0001/g, "#");
  out.push(`\\gdef${stage(args.length)}${params(args.length)}{${b}}`);
  return out;
}

// \mdp@T{SWITCH}{X} etc.: apply a two-way switch to the branches written in the source.
Object.assign(BASE, { "\\mdp@T": "#1{#2}{}", "\\mdp@F": "#1{}{#2}", "\\mdp@TF": "#1{#2}{#3}", "\\mdp@NTF": "#1{#3}{#2}" });

export interface Converted { plain: Map<string, string>; gdefs: Map<string, string[]>; skipped: string[] }

const DEF_RE = /\\(newcommand|renewcommand|providecommand|DeclareRobustCommand|def|gdef|DeclareMathOperator|DeclarePairedDelimiterX|DeclarePairedDelimiter|NewDocumentCommand|RenewDocumentCommand|ProvideDocumentCommand|DeclareDocumentCommand)(?![A-Za-z])(\*?)/g;

export function convertSty(tex: string): Converted {
  // Strip comments, and close line-break gaps between arguments (}\n  {): TeX skips them,
  // but some KaTeX functions (\mathchoice) do not.
  const src = tex.replace(/(^|[^\\])%.*$/gm, "$1").replace(/\}[ \t]*\n\s*\{/g, "}{");
  const plain = new Map<string, string>(), gdefs = new Map<string, string[]>(), skipped: string[] = [];
  const put = (name: string, r: string[] | string) => {
    plain.delete(name); gdefs.delete(name);
    Array.isArray(r) ? gdefs.set(name, r) : plain.set(name, r);
  };
  let leftover = "", last = 0, m: RegExpExecArray | null;
  DEF_RE.lastIndex = 0;
  while ((m = DEF_RE.exec(src))) {
    leftover += src.slice(last, m.index);
    const kind = m[1], star = m[2] === "*";
    let i = skipWs(src, DEF_RE.lastIndex);
    const nm = readName(src, i);
    if (!nm) { last = DEF_RE.lastIndex; continue; }
    const name = nm[0];
    i = skipWs(src, nm[1]);
    const end = (j: number) => { DEF_RE.lastIndex = last = j; };
    if (kind === "def" || kind === "gdef") {
      const pt = /^[^{]*/.exec(src.slice(i))![0];
      const body = readGroup(src, i + pt.length);
      if (!body) { end(i); continue; }
      put(name, pt.trim() ? [`\\gdef${name}${pt.trim()}{${body[0]}}`] : body[0]);
      end(body[1]);
    } else if (kind === "DeclareMathOperator") {
      const body = readGroup(src, i);
      if (!body) { end(i); continue; }
      put(name, `\\operatorname${star ? "*" : ""}{${body[0]}}`);
      end(body[1]);
    } else if (kind.startsWith("DeclarePairedDelimiter")) {
      let n = 1;
      const nb = readBracket(src, i);
      if (nb) { n = +nb[0]; i = skipWs(src, nb[1]); }
      const open = readGroup(src, i), close = open && readGroup(src, skipWs(src, open[1]));
      const body = kind.endsWith("X") && close ? readGroup(src, skipWs(src, close[1])) : null;
      if (!open || !close || (kind.endsWith("X") && !body)) { end(i); continue; }
      put(name, pairedDelimiter(name, kind.endsWith("X") ? n : 1, open[0].trim(), close[0].trim(), body ? body[0] : null));
      end((body ?? close)[1]);
    } else if (kind.endsWith("DocumentCommand")) {
      const spec = readGroup(src, i), body = spec && readGroup(src, skipWs(src, spec[1]));
      if (!spec || !body) { end(i); continue; }
      const r = documentCommand(name, spec[0], body[0]);
      if (typeof r === "string") skipped.push(`${name} (${r})`); else put(name, r);
      end(body[1]);
    } else {
      let n = 0, def: string | null = null;
      const nb = readBracket(src, i);
      if (nb) { n = +nb[0]; i = skipWs(src, nb[1]); const db = readBracket(src, i); if (db) { def = db[0]; i = skipWs(src, db[1]); } }
      const body = readGroup(src, i);
      if (!body) { end(i); continue; }
      if (!(kind === "providecommand" && (plain.has(name) || gdefs.has(name)))) put(name, newcommand(name, n, def, body[0]));
      end(body[1]);
    }
  }
  leftover += src.slice(last);
  if (/\\csname|\\@for|\\expandafter/.test(leftover))
    skipped.push("definitions generated by a loop (\\@for, \\csname, \\expandafter): expand them into plain \\newcommand lines");
  return { plain, gdefs, skipped };
}

// ---- loading, with an in-memory cache for warm processes ----

let cache: { key: string; macros: Record<string, any>; diags: Diag[] } | null = null;

export function loadMacros(sty: string[], define: Record<string, string>): { macros: Record<string, any>; diags: Diag[]; key: string } {
  const stamp = sty.map((f) => { try { return `${f}@${fs.statSync(f).mtimeMs}`; } catch { return `${f}@missing`; } });
  const key = JSON.stringify([stamp, define]);
  if (cache?.key !== key) {
    const diags: Diag[] = [];
    const plain = new Map<string, string>(), gdefs = new Map<string, string[]>();
    for (const f of sty) {
      let text: string;
      try { text = fs.readFileSync(f, "utf8"); } catch { diags.push({ level: "error", message: `cannot read macro file ${f}` }); continue; }
      const c = convertSty(text);
      for (const [k, v] of c.plain) { gdefs.delete(k); plain.set(k, v); }
      for (const [k, v] of c.gdefs) { plain.delete(k); gdefs.set(k, v); }
      for (const s of c.skipped) diags.push({ level: "warning", message: `${path.relative(process.cwd(), f) || f}: not converted: ${s}` });
    }
    const macros: Record<string, any> = { ...BASE, ...Object.fromEntries(plain) };
    for (const [name, defs] of gdefs) {
      try { katex.renderToString(defs.join(""), { macros, globalGroup: true, throwOnError: true }); }
      catch (e: any) { diags.push({ level: "warning", message: `not converted: ${name} (${e.rawMessage ?? e.message})` }); }
    }
    for (const [k, v] of Object.entries(define ?? {})) macros[k.startsWith("\\") ? k : `\\${k}`] = String(v);
    cache = { key, macros, diags };
  }
  return { macros: { ...cache.macros }, diags: cache.diags, key };
}
