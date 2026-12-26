// A small BibTeX/biblatex reader and two citation styles (author-year, numbered).

import fs from "node:fs";
import type { BibEntry, BibName, Diag } from "./types.js";
import { esc } from "./types.js";

function parseValue(s: string, i: number, strings: Record<string, string>): [string, number] {
  let out = "";
  for (;;) {
    while (/\s/.test(s[i])) i++;
    if (s[i] === "{") {
      let depth = 0, j = i;
      for (; j < s.length; j++) {
        if (s[j] === "\\") { j++; continue; }
        if (s[j] === "{") depth++;
        else if (s[j] === "}" && --depth === 0) break;
      }
      out += s.slice(i + 1, j); i = j + 1;
    } else if (s[i] === '"') {
      let depth = 0, j = i + 1;
      for (; j < s.length && !(s[j] === '"' && depth === 0); j++) { if (s[j] === "{") depth++; else if (s[j] === "}") depth--; }
      out += s.slice(i + 1, j); i = j + 1;
    } else {
      const m = /^[\w.:-]+/.exec(s.slice(i));
      if (!m) break;
      out += strings[m[0].toLowerCase()] ?? m[0]; i += m[0].length;
    }
    while (/\s/.test(s[i])) i++;
    if (s[i] !== "#") break;
    i++;
  }
  return [out, i];
}

/** biblatex's extended name format, "family=Geer, given=Sara, prefix=van de, useprefix=true", as biber
 *  reads it: keys in any order and case, and a part with a comma of its own in quotes, "family={A, B}"
 *  (here braces are enough). Null for a name that has no such parts. */
function nameParts(s: string): Record<string, string> | null {
  const parts = [""];
  let depth = 0, quoted = false;
  for (const c of s) {
    const k = parts.length - 1;
    if (c === "{") depth++; else if (c === "}") depth--;
    if (c === '"' && !depth && (quoted || !parts[k].trim())) quoted = !quoted;
    else if (c === "," && !depth && !quoted) parts.push("");
    else parts[k] += c;
  }
  const named: Record<string, string> = {};
  for (const p of parts) {
    const m = /^\s*([a-z-]+)\s*=\s*(.*?)\s*$/i.exec(p);
    if (m) named[m[1].toLowerCase()] = m[2];
  }
  return ["family", "given", "prefix", "suffix"].some((k) => k in named) ? named : null;
}

/** An option for the whole list, in the place of a name: "useprefix=true and family=...". */
const LIST_OPTION = /^(useprefix|nosortothers|nohashothers|uniquename|uniquelist|nametemplates|(?:sortingnamekey|uniquename|labelalphaname|namehash)templatename|(?:family|given|prefix|suffix|terse)inits)\s*=\s*([^\s,=]*)$/i;

/** With useprefix the prefix is part of the last name; without it, it comes after the initials. */
function extendedName(p: Record<string, string>, useprefix: string): BibName {
  const bare = (v = "") => v.replace(/^\{([^{}]*)\}$/, "$1").trim();
  if (!bare(p.family)) p = { suffix: p.suffix, family: `${p.prefix ?? ""} ${p.given ?? ""}`.trim() }; // "given=Plato"
  const { given = "", suffix } = p, family = bare(p.family), prefix = bare(p.prefix), inits = p["given-i"];
  const use = /^(true|1)$/i.test(p.useprefix ?? useprefix);
  const last = use && prefix ? prefix + (/['’-]$/.test(prefix) ? "" : " ") + family : family;
  const more: BibName[2] = {};
  if (prefix && !use) more.prefix = prefix;
  if (suffix) more.suffix = suffix;
  // given-i=JPS, a longer initial in braces; given={Jean Pierre} is one name, so it has one initial.
  if (inits) more.initials = [...inits.normalize("NFC").matchAll(/\{([^{}]*)\}|[^\s~.{}]/gu)].map((m) => `${m[1] ?? m[0]}.`).join(" ");
  else if (/^\{[^{}]*\}$/.test(given)) more.initials = initials(bare(given).split(/\s/)[0]);
  return Object.keys(more).length ? [given, last, more] : [given, last];
}

/** "Last, First and First Last" → [[first, last], ...] */
function parseNames(s: string): BibName[] {
  const parts: string[] = [];
  let depth = 0, cur = "";
  const words = s.split(/(\s+and\s+)/);
  for (const w of words) {
    if (/^\s+and\s+$/.test(w) && depth === 0) { parts.push(cur); cur = ""; continue; }
    for (const c of w) { if (c === "{") depth++; else if (c === "}") depth--; }
    cur += w;
  }
  parts.push(cur);
  let useprefix = "false";
  return parts.map((p) => p.trim()).filter((p) => {
    const o = LIST_OPTION.exec(p);
    if (o?.[1].toLowerCase() === "useprefix") useprefix = o[2] || "true";
    return p && !o;
  }).map((p): BibName => {
    const x = nameParts(p);
    if (x) return extendedName(x, useprefix);
    if (p.includes(",")) { const [last, first] = p.split(/,\s*/); return [first ?? "", last]; }
    const ws = p.split(/\s+(?![^{]*\})/);
    return [ws.slice(0, -1).join(" "), ws[ws.length - 1]];
  });
}

export function parseBib(text: string): { entries: Map<string, BibEntry>; diags: Diag[] } {
  const entries = new Map<string, BibEntry>(), diags: Diag[] = [], strings: Record<string, string> = {};
  const re = /@(\w+)\s*[{(]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const type = m[1].toLowerCase();
    let i = re.lastIndex;
    if (type === "comment" || type === "preamble") continue;
    if (type === "string") {
      const k = /^\s*([\w.:-]+)\s*=/.exec(text.slice(i));
      if (k) { const [v, j] = parseValue(text, i + k[0].length, strings); strings[k[1].toLowerCase()] = v; re.lastIndex = j; }
      continue;
    }
    const km = /^\s*([^,\s]+)\s*,/.exec(text.slice(i));
    if (!km) continue;
    const key = km[1];
    i += km[0].length;
    const fields: Record<string, string> = {};
    for (;;) {
      const f = /^\s*([\w-]+)\s*=\s*/.exec(text.slice(i));
      if (!f) break;
      const [v, j] = parseValue(text, i + f[0].length, strings);
      fields[f[1].toLowerCase()] = v.replace(/\s+/g, " ").trim();
      i = j;
      if (text[i] === ",") i++;
    }
    if (entries.has(key)) diags.push({ level: "warning", message: `duplicate bibliography key ${key}` });
    entries.set(key, { key, type, fields, authors: parseNames(fields.author ?? fields.editor ?? "") });
    re.lastIndex = i;
  }
  return { entries, diags };
}

const bibCache = new Map<string, { mtime: number; entries: Map<string, BibEntry>; diags: Diag[] }>();
export function loadBib(files: string[]): { entries: Map<string, BibEntry>; diags: Diag[] } {
  const entries = new Map<string, BibEntry>(), diags: Diag[] = [];
  for (const f of files) {
    let hit = bibCache.get(f);
    try {
      const mtime = fs.statSync(f).mtimeMs;
      if (!hit || hit.mtime !== mtime) { hit = { mtime, ...parseBib(fs.readFileSync(f, "utf8")) }; bibCache.set(f, hit); }
    } catch { diags.push({ level: "error", message: `cannot read bibliography ${f}` }); continue; }
    for (const [k, v] of hit.entries) entries.set(k, v);
    diags.push(...hit.diags.map((d) => ({ ...d, message: `${f}: ${d.message}` })));
  }
  return { entries, diags };
}

// ---- TeX in field values → HTML ----

const ACCENTS: Record<string, string> = { '"': "̈", "'": "́", "`": "̀", "^": "̂", "~": "̃", "=": "̄", ".": "̇", c: "̧", v: "̌", u: "̆", H: "̋", k: "̨" };
const LETTERS: Record<string, string> = { ss: "ß", o: "ø", O: "Ø", aa: "å", AA: "Å", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", l: "ł", L: "Ł", i: "ı" };

export function texToHtml(s: string, math: (tex: string) => string): string {
  const parts = s.split(/(\$[^$]+\$)/);
  return parts.map((p, k) => {
    if (k % 2) return math(p.slice(1, -1));
    // Accents first: escaping would turn \" into \&quot;.
    const accented = p
      .replace(/\\([`'^"~=.])\s*\{?\\?([A-Za-z])\}?/g, (_, a, c) => (c + ACCENTS[a]).normalize("NFC"))
      .replace(/\\([cvuHk])\s*\{(\\?[A-Za-z])\}/g, (_, a, c) => (c.replace("\\", "") + ACCENTS[a]).normalize("NFC"))
      .replace(/\\(ss|aa|AA|ae|AE|oe|OE|o|O|l|L|i)(?![A-Za-z])\s?/g, (_, c) => LETTERS[c]);
    const h = esc(accented)
      .replace(/\\(emph|textit)\{([^{}]*)\}/g, "<em>$2</em>")
      .replace(/\\textbf\{([^{}]*)\}/g, "<strong>$1</strong>")
      .replace(/\\(url|texttt)\{([^{}]*)\}/g, "$2")
      .replace(/\\([&%$#_{}])/g, "$1")
      .replace(/---/g, "—").replace(/--/g, "–").replace(/~/g, "&nbsp;");
    return h.replace(/[{}]/g, "");
  }).join("");
}

// ---- formatting ----

const lastName = (a: BibName, math: (t: string) => string) => texToHtml(a[1], math);
export function year(e: BibEntry): string {
  return e.fields.year ?? e.fields.date?.slice(0, 4) ?? "n.d.";
}
export function shortAuthors(e: BibEntry, math: (t: string) => string): string {
  const a = e.authors;
  if (!a.length) return texToHtml(e.fields.title ?? e.key, math);
  if (a.length === 1) return lastName(a[0], math);
  if (a.length === 2) return `${lastName(a[0], math)} and ${lastName(a[1], math)}`;
  return `${lastName(a[0], math)} et al.`;
}
const initials = (first: string) => first.split(/[\s~]+/).filter(Boolean).map((w) => w.replace(/[{}]/g, "")).map((w) => (w.includes("-") ? w.split("-").map((x) => x[0] + ".").join("-") : w[0] + ".")).join(" ");
function fullAuthors(e: BibEntry, math: (t: string) => string): string {
  const names = e.authors.map(([first, last, more]) => {
    const rest = [more?.initials ?? initials(first), more?.prefix].filter(Boolean).join(" ");
    return texToHtml(last + (more?.suffix ? ` ${more.suffix}` : ""), math) + (rest ? `, ${texToHtml(rest, math)}` : "");
  });
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

// A full stop, unless the text already ends with one (an initial) or with ? or !.
const stop = (s: string) => (!s || /[.?!]$/.test(s) ? s : s + ".");

export function formatEntry(e: BibEntry, style: "author-year" | "numbered", math: (t: string) => string): string {
  const f = e.fields, t = (s: string) => texToHtml(s, math);
  const venue = f.journaltitle ?? f.journal ?? f.booktitle ?? (f.publisher && e.type === "book" ? undefined : f.howpublished);
  const bits: string[] = [];
  if (venue) {
    let v = `<em>${t(venue)}</em>`;
    if (f.volume) v += `, ${t(f.volume)}${f.number ? `(${t(f.number)})` : ""}`;
    if (f.pages) v += `, ${t(f.pages).replace(/-+/, "–")}`;
    bits.push(v);
  }
  if (f.publisher) bits.push(t(f.publisher));
  const eprint = f.eprint && /arxiv/i.test(f.archiveprefix ?? f.eprinttype ?? "arxiv") ? `arXiv:${f.eprint}` : null;
  const url = f.doi ? `https://doi.org/${f.doi}` : f.url ?? (eprint ? `https://arxiv.org/abs/${f.eprint}` : null);
  if (eprint && !venue) bits.push(url ? `<a href="${esc(url)}">${esc(eprint)}</a>` : esc(eprint));
  else if (url) bits.push(`<a href="${esc(url)}">${esc(f.doi ? `doi:${f.doi}` : eprint ?? url)}</a>`);
  const title = f.title ? stop(t(f.title)) : "";
  const authors = e.authors.length ? fullAuthors(e, math) : "";
  if (style === "author-year") return `${authors} (${esc(year(e))}). ${title} ${bits.join(". ")}${bits.length ? "." : ""}`.trim();
  return `${stop(authors)} ${title} ${bits.join(". ")}${bits.length ? ", " : " "}${esc(year(e))}.`.trim();
}
