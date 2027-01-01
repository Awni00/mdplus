// Includes: a line holding only `[Text](path.md){.include}` is replaced by that file's text before
// parsing, as LaTeX's \input does. The spliced source remembers where each of its lines came from,
// so diagnostics, comments and scroll sync point into the right file.
//
// - Paths resolve from the including file's folder; included files may include others.
// - An included file's front matter is dropped. A block it leaves open (``` fence, <!--, :::) is
//   closed at its end, with a warning, so it cannot swallow what follows.
// - Footnote and link definitions share one namespace: a label defined in two files is an error.
// - Included text is copied verbatim, so an edit of the spliced source maps back to one file.

import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { splitFrontMatter } from "./config.js";
import { isContainer } from "./structure.js";
import type { Diag } from "./types.js";

const MARK = "{.include}";
const INCLUDE = /^ {0,3}\[[^\]\n]*\]\((?:<([^>\n]+)>|([^()\s]+))\)\{\.include\}[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const DIV = /^ {0,3}(:{3,})(.*)$/;
const DEF = /^ {0,3}\[(\^?[^\]\n]+)\]:/;
const TITLE_KEYS = ["title", "subtitle", "description", "author", "date"];
const MAX_DEPTH = 16;

const IGNORED = "front matter of an included file is ignored: ", IGNORED_END = " (shared settings belong in the note's front matter or the config)";
/** The warnings of a splice without the keys a project declares as its own (frontmatter.allow):
 *  those are metadata, in a section file as in a note. The settings are known only after the splice. */
export function withoutAllowed(diags: Diag[], allow: string[]): Diag[] {
  if (!allow.length) return diags;
  return diags.flatMap((d) => {
    if (!d.message.startsWith(IGNORED) || !d.message.endsWith(IGNORED_END)) return [d];
    const keys = d.message.slice(IGNORED.length, -IGNORED_END.length).split(", ").filter((k) => !allow.includes(k));
    return keys.length ? [{ ...d, message: `${IGNORED}${keys.join(", ")}${IGNORED_END}` }] : [];
  });
}

export interface Spliced {
  src: string;              // the note with its includes spliced in
  files: string[];          // the note, then each file it includes or looks for (absolute paths)
  missing: string[];        // those of them that could not be read
  diags: Diag[];            // lines are spliced lines, except where `file` is set
  /** Where a spliced line (0-based) comes from; null for a line the splice inserted. */
  origin(line: number): { file: string; line: number } | null;
  /** The first spliced line (0-based) showing `line` of `file`, or the next of its lines that is
   *  shown (an include line is not); null if none is. */
  lineOf(file: string, line: number): number | null;
  /** Maps a change of the spliced source to the same change of one file; null when it is not
   *  inside one file's text. */
  toFile(c: { start: number; end: number; text: string }): { file: string; start: number; end: number; text: string } | null;
}

const read0 = (f: string) => fs.readFileSync(f, "utf8");
const starts = (s: string) => { const a = [0]; for (let i = s.indexOf("\n"); i !== -1; i = s.indexOf("\n", i + 1)) a.push(i + 1); return a; };

export function splice(src: string, file: string, read: (abs: string) => string = read0): Spliced {
  const main = file ? path.resolve(file) : "";
  if (!src.includes(MARK)) {
    // No includes: every line is the note's own.
    return {
      src, files: [main], missing: [], diags: [],
      origin: (line) => ({ file: main, line }),
      lineOf: (f, line) => (f === main ? line : null),
      toFile: (c) => ({ file: main, ...c }),
    };
  }

  const files = [main], texts = [src], diags: Diag[] = [], missing = new Set<number>();
  const out: string[] = [], fileOf: number[] = [], lineNo: number[] = [];
  const push = (s: string, f: number, n: number) => { out.push(s); fileOf.push(f); lineNo.push(n); };
  const defs = new Map<string, { f: number; at: number; label: string }>();
  const rel = (f: string) => path.relative(path.dirname(main) || process.cwd(), f).split(path.sep).join("/");

  function walk(f: number, chain: number[]) {
    const lines = texts[f].split("\n");
    let from = 0;
    if (chain.length > 1) {
      const fm = splitFrontMatter(texts[f]);
      if (fm.yaml !== null) {
        from = fm.lines;
        let keys: string[] = [];
        try { keys = Object.keys(YAML.parse(fm.yaml) ?? {}).filter((k) => !TITLE_KEYS.includes(k)); } catch { /* ignored anyway */ }
        if (keys.length) diags.push({ level: "warning", file: files[f], line: 1, message: `${IGNORED}${keys.join(", ")}${IGNORED_END}` });
      }
    }
    let fence: { mark: string; at: number } | null = null, comment = -1;
    const divs: { n: number; at: number }[] = [];
    for (let i = from; i < lines.length; i++) {
      const s = lines[i].replace(/\r$/, "");   // matched without a CRLF file's \r; copied as it is
      let m: RegExpExecArray | null;
      if (fence) {
        if ((m = FENCE.exec(s)) && m[1][0] === fence.mark[0] && m[1].length >= fence.mark.length && !m[2].trim()) fence = null;
      } else if (comment >= 0) {
        if (s.includes("-->")) comment = -1;
      } else if ((m = FENCE.exec(s)) && !(m[1][0] === "`" && m[2].includes("`"))) {
        fence = { mark: m[1], at: out.length };
      } else if (/^ {0,3}<!--/.test(s) && !s.slice(s.indexOf("<!--") + 4).includes("-->")) {
        comment = out.length;
      } else if ((m = DIV.exec(s))) {
        // As markdown-it-container: a bare ::: closes the outermost open block it is long enough
        // for, and every block inside it.
        const n = m[1].length, k = divs.findIndex((d) => d.n <= n);
        if (isContainer(m[2])) divs.push({ n, at: out.length });
        else if (!m[2].trim() && k >= 0) divs.length = k;
      } else if ((m = INCLUDE.exec(s)) && include(m[1] ?? m[2], f, chain, out.length + 1)) {
        continue;
      } else if ((m = DEF.exec(s))) {
        const key = m[1].toLowerCase().replace(/\s+/g, " "), seen = defs.get(key);
        if (!seen) defs.set(key, { f, at: out.length + 1, label: m[1] });
        else if (seen.f !== f) {
          const what = (label: string) => `${key.startsWith("^") ? "footnote" : "link definition"} [${label}] is also defined in`;
          const why = "footnote and link labels are shared by all files of a note";
          diags.push({ level: "error", line: seen.at, message: `${what(seen.label)} ${rel(files[f])}: ${why}` });
          diags.push({ level: "error", line: out.length + 1, message: `${what(m[1])} ${rel(files[seen.f])}: ${why}` });
        }
      }
      push(lines[i], f, i);
    }
    if (chain.length === 1) return;
    // A block left open would run on into the next file: close it here.
    const open = (what: string, at: number, close: string) => {
      diags.push({ level: "warning", line: at + 1, message: `${what} is not closed in ${rel(files[f])}; it is closed at the end of the file` });
      push(close, -1, -1);
    };
    if (fence) open("code block", fence.at, fence.mark);
    if (comment >= 0) open("HTML comment", comment, "-->");
    for (const d of divs.reverse()) open("::: block", d.at, ":".repeat(d.n));
  }

  // Splices one include; false leaves the line as written (a link), with an error on it.
  function include(target: string, f: number, chain: number[], line: number): boolean {
    const fail = (message: string) => { diags.push({ level: "error", line, message }); return false; };
    if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) return fail(`include of ${target}: only local files can be included`);
    let abs: string;
    try { abs = path.resolve(path.dirname(files[f]) || process.cwd(), decodeURIComponent(target)); } catch { abs = path.resolve(path.dirname(files[f]), target); }
    const known = files.indexOf(abs);
    if (known >= 0 && chain.includes(known)) return fail(`include cycle: ${[...chain.slice(chain.indexOf(known)), known].map((i) => rel(files[i])).join(" → ")}`);
    if (chain.length > MAX_DEPTH) return fail(`includes nested more than ${MAX_DEPTH} deep`);
    const notFound = () => fail(`included file not found: ${target}`);
    if (missing.has(known)) return notFound();
    let text: string;
    try { text = known >= 0 ? texts[known] : read(abs); } catch { missing.add(files.push(abs) - 1); texts.push(""); return notFound(); }
    const g = known >= 0 ? known : files.push(abs) - 1;
    texts[g] = text;
    push("", -1, -1);
    walk(g, [...chain, g]);
    push("", -1, -1);
    return true;
  }

  walk(0, [0]);
  const spliced = out.join("\n");
  let lineStarts: number[] | null = null;
  const fileStarts = new Map<number, number[]>();
  return {
    src: spliced, files, missing: [...missing].map((i) => files[i]), diags,
    origin: (line) => (fileOf[line] >= 0 && line < out.length ? { file: files[fileOf[line]], line: lineNo[line] } : null),
    lineOf: (file, line) => {
      let best: number | null = null;
      for (let i = 0; i < out.length; i++) {
        if (fileOf[i] < 0 || files[fileOf[i]] !== file || lineNo[i] < line) continue;
        if (lineNo[i] === line) return i;
        if (best === null || lineNo[i] < lineNo[best]) best = i;
      }
      return best;
    },
    toFile: (c) => {
      lineStarts ??= starts(spliced);
      const ls = lineStarts;
      const at = (p: number) => { let lo = 0, hi = ls.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ls[mid] <= p) lo = mid; else hi = mid - 1; } return [lo, p - ls[lo]]; };
      const [l0, c0] = at(c.start);
      let [l1, c1] = at(c.end);
      const f = fileOf[l0];
      if (f < 0) return null;
      const same = (l: number) => fileOf[l] === f && lineNo[l] === lineNo[l0] + (l - l0);
      // The end may sit at the start of the line after the file's text: the end of its last line.
      if (l1 > l0 && c1 === 0 && !same(l1)) { l1--; c1 = ls[l1 + 1] - ls[l1]; }
      for (let l = l0; l <= l1; l++) if (!same(l)) return null;
      if (!fileStarts.has(f)) fileStarts.set(f, starts(texts[f]));
      const fsx = fileStarts.get(f)!, len = texts[f].length;
      return { file: files[f], start: Math.min(fsx[lineNo[l0]] + c0, len), end: Math.min(fsx[lineNo[l1]] + c1, len), text: c.text };
    },
  };
}
