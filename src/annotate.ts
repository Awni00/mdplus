// Edits to a note's source for comments made from the serve page: add a comment on a selection,
// reply to a thread, edit or delete one comment, resolve a thread; suggest an edit on a selection,
// revise, accept or reject one. Pure text in, text out; serve does the reading and writing.
// ("source" writes nothing: it gives a selection's source, which the Suggest composer starts from.)
//
// markdown-it knows the source lines of a block but not positions inside it, so a selection
// arrives as its block's lines plus the selected content in pieces (text, math, other), and is
// found again in the block's source. When it cannot be found exactly (it spans markup that
// would break if wrapped), the comment is attached as a point at the end of the block.
// A comment on a whole display, ::: block, figure or table ("block") is a new thread at the end of
// the line that holds such threads: the closing $$ line, the opening ::: line, the image line or
// the caption line (their last line, should they run over several).

import { AUTHOR, scanThread } from "./comments.js";
import type { Thread } from "./types.js";

export type Piece = { t: string } | { m: string } | { any: 1 };
export type Edit =
  | { op: "add"; l: [number, number]; pieces: Piece[] | null; frac?: number; text: string; block?: "math" | "env" | "fig" | "tab" }
  | { op: "reply"; thread: number; text: string }
  | { op: "edit"; thread: number; comment: number; text: string }
  | { op: "delete"; thread: number; comment: number }
  | { op: "resolve"; thread: number }
  | { op: "accept"; thread: number }
  | { op: "reject"; thread: number }
  | { op: "source"; l: [number, number]; pieces: Piece[] | null; frac?: number }
  | { op: "suggest"; l: [number, number]; pieces: Piece[] | null; frac?: number; old?: string; text: string; why?: string }
  | { op: "revise"; thread: number; text: string; why?: string };
export type Result = { src: string; exact: boolean; text?: string };

const fail = (message: string): never => { throw new Error(message); };
const lineStart = (src: string, line: number) => { let at = 0; for (let i = 0; i < line; i++) { at = src.indexOf("\n", at) + 1; if (!at) return src.length; } return at; };

/** A comment's text as it goes in the source: on one line, and unable to close the comment early. */
function body(text: string): string {
  const b = text.trim().replace(/\s+/g, " ").replace(/<<\}/g, "<< }");
  return b || fail("the comment is empty");
}
const comment = (author: string, text: string) => `{>>@${author.replace(/[^\w.-]/g, "") || "me"}: ${body(text)}<<}`;

function locate(src: string, threads: Thread[], n: number) {
  const t = threads[n] ?? fail("no such thread");
  const a = lineStart(src, t.line - 1), nl = src.indexOf("\n", a), line = src.slice(a, nl === -1 ? src.length : nl);
  // The same text may also be part of another thread: its first comments, or those after its mark or
  // after another comment (of a thread that starts before them on the line, or on a line above).
  const whole = (at: number) => {
    const s = scanThread(src, a + at, src.length);
    if (!s || src.slice(a + at, s.end).split("\n")[0] !== t.head) return false;
    const pre = line.slice(0, at), end = t.head.startsWith("{>>") && /(==|\+\+|--|~~|<<)\}$/.exec(pre);
    if (!end) return true;
    if (!pre.includes(end[1] === "<<" ? "{>>" : "{" + end[1])) return false;
    for (let k = pre.indexOf("{"); k !== -1; k = pre.indexOf("{", k + 1)) if (scanThread(src, a + k, src.length)?.comments.some(([c]) => c === a + at + 3)) return false;
    return true;
  };
  let at = -1, earlier = threads.slice(0, n).filter((x) => x.line === t.line && x.head === t.head).length;
  do { at = line.indexOf(t.head, at + 1); if (at === -1) fail("cannot find the thread in the source"); } while (!whole(at) || earlier-- > 0);
  const found = scanThread(src, a + at, src.length);
  if (!found || !(found.comments.length || (found.kind && found.kind !== "hl"))) fail("cannot find the thread in the source");
  return { start: a + at, ...found! };
}

// A pattern for rendered text as it may appear in the source: flexible whitespace (and quote
// markers of wrapped lines), typographic quotes and dashes, optional backslash escapes.
const TYPO: Record<string, string> = { "“": "[\"“”]", "”": "[\"“”]", '"': "[\"“”]", "‘": "['‘’]", "’": "['‘’]", "'": "['‘’]", "–": "(?:–|--)", "—": "(?:—|---)", "…": "(?:…|\\.\\.\\.)" };
const flex = (s: string) => s.replace(/\s+|[^\s\w]/g, (c) => (/\s/.test(c) ? "[\\s>]+" : TYPO[c] ?? `\\\\?${c.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&")}`));

function pattern(pieces: Piece[]): RegExp | null {
  const ps = pieces.filter((p) => !("t" in p) || p.t);
  if (!ps.length || "any" in ps[0] || "any" in ps[ps.length - 1]) return null;
  let re = "", prev = "";
  for (const p of ps) {
    const kind = "t" in p ? "t" : "m" in p ? "m" : "any";
    if (kind === "any") re += "[\\s\\S]{1,300}?";
    else {
      if (prev && prev !== "any") re += "[\\s\\S]{0,200}?";   // markup between two pieces: *, `, ](url) ...
      re += "t" in p ? flex(p.t) : `(?:\\$\\$?|\\\\[(\\[])\\s*${flex((p as any).m.trim())}\\s*(?:\\$\\$?|\\\\[)\\]])`;
    }
    prev = kind;
  }
  try { return new RegExp(re, "g"); } catch { return null; }
}

// Wrapping must not cut through emphasis, code, math or a link.
function balanced(s: string): boolean {
  const t = s.replace(/`[^`]*`/g, "").replace(/\$\$?[^$]*\$\$?/g, "").replace(/\\./g, "").replace(/(?<=\w)_(?=\w)/g, "");
  if (t.includes("`") || t.includes("$")) return false;   // an unclosed code span or formula
  let depth = 0;
  for (const c of t) { if (c === "[") depth++; else if (c === "]" && --depth < 0) return false; }
  // Emphasis markers must pair up: each run of *, _ or ~ closes the same run opened before it.
  const open: string[] = [];
  for (const run of t.match(/\*+|_+|~+/g) ?? []) { if (open[open.length - 1] === run) open.pop(); else open.push(run); }
  return depth === 0 && !open.length;
}

/** Whether a position after this prefix is inside a code span or math. */
const inside = (prefix: string) => { const t = prefix.replace(/\\./g, ""); return t.split("`").length % 2 === 0 || t.split("$").length % 2 === 0; };

/** Where a selection is in the source: its block (from `a`), and the span of the block to wrap
 *  (null when it cannot be found exactly). Fails when it overlaps a mark or a comment. */
function span(src: string, e: { l: [number, number]; pieces: Piece[] | null; frac?: number }): { a: number; block: string; hit: [number, number] | null } {
  const [l0, l1] = e.l ?? [];
  if (!Number.isInteger(l0) || !Number.isInteger(l1) || l0 < 0 || l1 <= l0) fail("bad block lines");
  const a = lineStart(src, l0), block = src.slice(a, lineStart(src, l1)).replace(/\s+$/, "");
  if (!block) fail("the block is not in the source");
  const re = e.pieces && pattern(e.pieces);
  if (re) {
    const hits: [number, number][] = [];
    for (let m; (m = re.exec(block)); re.lastIndex = m.index + 1) hits.push([m.index, m.index + m[0].length]);
    // Several places match: take the one nearest to where the selection was in the rendered block.
    const want = (e.frac ?? 0) * block.length;
    const hit = hits.sort((x, y) => Math.abs(x[0] - want) - Math.abs(y[0] - want))[0];
    if (hit) {
      // Inside or across a highlight, a suggestion or a comment: open marks before it, or a marker in it.
      const marks = (s: string) => (s.match(/\{(==|\+\+|--|~~|>>)/g) ?? []).length - (s.match(/(==|\+\+|--|~~|<<)\}/g) ?? []).length;
      if (marks(block.slice(0, hit[0])) > 0 || /\{(==|\+\+|--|~~|>>)|(==|\+\+|--|~~|<<)\}/.test(block.slice(hit[0], hit[1]))) fail("the selection overlaps an existing comment: reply to that thread instead");
      // Take in emphasis or code markers around the selection when that keeps the markup whole.
      let s = hit[0], t = hit[1];
      while (s > 0 && "*_~`".includes(block[s - 1])) s--;
      while (t < block.length && "*_~`".includes(block[t])) t++;
      for (const [x, y] of [[s, t], hit, [s, hit[1]], [hit[0], t]]) {
        const sel = block.slice(x, y);
        if (!balanced(sel) || inside(block.slice(0, x)) || (block[y - 1] === "]" && block[y] === "(")) continue;
        return { a, block, hit: [x, y] };
      }
    }
  }
  return { a, block, hit: null };
}

function add(src: string, e: Extract<Edit, { op: "add" }>, c: string): Result {
  const { a, block, hit } = span(src, e);
  if (hit) return { src: `${src.slice(0, a + hit[0])}{==${block.slice(hit[0], hit[1])}==}${c}${src.slice(a + hit[1])}`, exact: true };
  const label = /\s*\{#[\w:.-]+\}$/.exec(block);   // a heading's {#sec:key} stays last
  const at = a + block.length - (label ? label[0].length : 0);
  return { src: src.slice(0, at) + c + src.slice(at), exact: false };
}

function addToBlock(src: string, e: Extract<Edit, { op: "add" }>, c: string): { src: string; exact: boolean } {
  const [l0, l1] = e.l ?? [];
  if (!Number.isInteger(l0) || !Number.isInteger(l1) || l0 < 0 || l1 <= l0) fail("bad block lines");
  const n = e.block === "env" ? l0 : l1 - 1, a = lineStart(src, n), nl = src.indexOf("\n", a);
  const line = src.slice(a, nl === -1 ? src.length : nl).trimEnd(), first = src.slice(lineStart(src, l0), a + line.length);
  const looks = e.block === "math" ? /\$\$|\\\]/.test(line) : e.block === "env" ? /^\s*:::/.test(line) : (e.block === "fig" ? /^\s*(!\[|:\s)/ : /^\s*:\s/).test(first);   // a drawn figure's is its caption line
  if (!looks) fail("the block is not in the source");
  // A space before it: a comment right after another one would be a reply to it.
  return { src: src.slice(0, a + line.length) + " " + c + src.slice(a + line.length), exact: true };
}

// ---------- suggested edits ----------

/** The change from `a` to `b` without the words they share at both ends: `pre` + (old → neu) + `post`.
 *  Words are cut whole (a formula, a code span or a link is one word), and when a half would cut
 *  through emphasis or code, the whole texts are the change. */
export function narrowest(a: string, b: string): { pre: string; old: string; neu: string; post: string } {
  const tok = (s: string) => s.match(/\$\$[\s\S]*?\$\$|\$(?:\\.|[^$\\])+\$|\\\([\s\S]*?\\\)|`[^`]*`|!?\[[^\]]*\]\([^)]*\)|\s+|[^\s$`]+|[\s\S]/g) || [];
  const x = tok(a), y = tok(b);
  let i = 0, j = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
  const old = x.slice(i, x.length - j).join(""), neu = y.slice(i, y.length - j).join("");
  if (!balanced(old) || !balanced(neu)) return { pre: "", old: a, neu: b, post: "" };
  return { pre: x.slice(0, i).join(""), old, neu, post: x.slice(x.length - j).join("") };
}

const MARKER = /\{(==|\+\+|--|~~|>>)|(==|\+\+|--|~~|<<)\}|~>/;

/** The suggestion turning `old` into `text`: the narrowest mark with the shared words around it. */
function suggestion(old: string, neu: string, line: string): { pre: string; mark: string; post: string } {
  if (MARKER.test(neu)) fail("the new text cannot contain CriticMarkup ({++, {--, {~~, ~>, {>> …)");
  if (/\n[ \t]*\n/.test(neu)) fail("the new text cannot hold a blank line: a suggestion stays within one paragraph");
  if (/\n/.test(neu) && /^(?:[\s>]|[-*+]\s|\d+[.)]\s)*(#{1,6}\s|\||:::|\[!)/.test(line)) fail("a line break would end the heading, title or table row");
  if (/\n[ \t]*([-*+]\s|>|#{1,6}\s|\d+[.)]\s|\||```|~~~|:::|\$\$)|\n[ \t]*(=+|-+|\*+|_+)[ \t]*(\n|$)/.test(neu)) fail("a line of the new text would start a new block (a list, quote, heading …)");
  // An odd ` or $ would pair with one elsewhere in the paragraph and swallow the mark.
  const odd = (c: string) => (neu.replace(/\\./g, "").split(c).length - 1) % 2 === 1;
  if (odd("`") || odd("$")) fail("the new text has an unclosed ` or $");
  const n = narrowest(old, neu);
  if (!n.old.trim() && !n.neu.trim()) fail(n.old === n.neu ? "the text is unchanged" : "only the spacing changes: edit the note instead");
  if (!n.neu) return { pre: n.pre, mark: `{--${n.old}--}`, post: n.post };
  if (!n.old) return { pre: n.pre, mark: `{++${n.neu}++}`, post: n.post };
  if (n.old.includes("~>")) fail("the text to replace contains ~>, which CriticMarkup cannot hold");
  return { pre: n.pre, mark: `{~~${n.old}~>${n.neu}~~}`, post: n.post };
}
/** A suggestion's first comment: signed, empty when no reason is given. */
const signed = (author: string, why?: string) => { const w = (why ?? "").trim(); return w ? comment(author, w) : `{>>@${author.replace(/[^\w.-]/g, "") || "me"}:<<}`; };
const lineAt = (src: string, at: number) => { const a = src.lastIndexOf("\n", at - 1) + 1, b = src.indexOf("\n", at); return src.slice(a, b === -1 ? src.length : b); };
const NOT_FOUND = "the selection cannot be found exactly in the source (it crosses markup): select less";

/** The one replacement that turns `a` into `b`: for editors, which apply a change rather than a new text. */
export function changeOf(a: string, b: string): { start: number; end: number; text: string } {
  let s = 0, e = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return { start: s, end: a.length - e, text: b.slice(s, b.length - e) };
}

/** Applies one edit to the source. `threads` are those of a render of this same source. */
export function applyEdit(src: string, threads: Thread[], e: Edit, author: string): Result {
  if (e.op === "add") return e.block ? addToBlock(src, e, comment(author, e.text)) : add(src, e, comment(author, e.text));
  if (e.op === "source" || e.op === "suggest") {
    const { a, block, hit } = span(src, e);
    if (!hit) fail(NOT_FOUND);
    const old = block.slice(hit![0], hit![1]);
    if (e.op === "source") return { src, exact: true, text: old };
    if (e.old != null && e.old !== old) fail("that passage changed in the note: select it again");
    const m = suggestion(old, String(e.text ?? "").trim(), lineAt(src, a + hit![0]));
    return { src: src.slice(0, a + hit![0]) + m.pre + m.mark + signed(author, e.why) + m.post + src.slice(a + hit![1]), exact: true };
  }
  const t = locate(src, threads, e.thread);
  // A reply to a suggestion without comments: an empty unsigned comment first, which keeps it
  // unsigned (the first comment says who suggested it).
  if (e.op === "reply") return { src: src.slice(0, t.end) + (t.comments.length ? "" : "{>><<}") + comment(author, e.text) + src.slice(t.end), exact: true };
  if (e.op === "edit" || e.op === "delete") {
    const [a, b] = t.comments[e.comment] ?? fail("no such comment");
    // The author stays as written; only the text after it changes (an empty `@name:` gets its space).
    const by = AUTHOR.exec(src.slice(a, b))?.[0] ?? "";
    if (e.op === "edit") return { src: src.slice(0, a + by.length) + (by && !/\s$/.test(by) ? " " : "") + body(e.text) + src.slice(b), exact: true };
    // A suggestion's first comment says who suggested it: deleting it clears its text, keeps the name.
    if (t.kind && t.kind !== "hl" && e.comment === 0) {
      if (!src.slice(a + by.length, b).trim()) fail("the comment is already empty");
      return { src: src.slice(0, a + by.length).trimEnd() + src.slice(b), exact: true };
    }
    // Deleting the only comment of a thread is resolving it.
    if (t.comments.length > 1) return { src: src.slice(0, a - 3) + src.slice(b + 3), exact: true };
  }
  const sg = t.kind && t.kind !== "hl";
  if (e.op === "accept" || e.op === "reject") {
    // The suggestion and its whole thread give way to the new text (accept) or the old (reject).
    if (!sg) fail("this thread is not on a suggestion");
    const keep = e.op === "accept" ? t.neu : t.old, text = keep ? src.slice(keep[0], keep[1]) : "";
    // Nothing left between two spaces, or between a space and punctuation: one space goes too.
    const tidy = !text && src[t.start - 1] === " " && /^([ \n.,;:!?)]|$)/.test(src.slice(t.end, t.end + 1)) ? 1 : 0;
    return { src: src.slice(0, t.start - tidy) + text + src.slice(t.end), exact: true };
  }
  if (e.op === "revise") {
    // Edit on a suggestion: its new text and its reason; the mark is written anew (it may narrow,
    // or change kind), its thread kept.
    if (!sg) fail("this thread is not on a suggestion");
    if (!t.old && !String(e.text ?? "").trim()) fail("an insertion of nothing: reject it instead");
    // The new text keeps the spaces at the ends of the text it stands for ("always " stays spaced).
    const old = t.old ? src.slice(t.old[0], t.old[1]) : "", ref = t.neu ? src.slice(t.neu[0], t.neu[1]) : old, text = String(e.text ?? "").trim();
    const m = suggestion(old, text && /^\s*/.exec(ref)![0] + text + /\s*$/.exec(ref)![0], lineAt(src, t.start));
    const markEnd = t.comments.length ? t.comments[0][0] - 3 : t.end;
    let thread = src.slice(markEnd, t.end);
    if (e.why != null) {
      const [a, b] = t.comments[0] ?? [markEnd, markEnd], by = t.comments.length ? AUTHOR.exec(src.slice(a, b))?.[0] ?? "" : "";
      const w = String(e.why).trim() ? body(e.why) : "";
      thread = t.comments.length ? src.slice(markEnd, a + by.length).trimEnd() + (w && by ? " " : "") + w + src.slice(b, t.end) : signed(author, e.why);
    }
    return { src: src.slice(0, t.start) + m.pre + m.mark + thread + m.post + src.slice(t.end), exact: true };
  }
  if (e.op === "resolve" || e.op === "delete") {
    if (sg) fail("a suggestion is accepted or rejected, not resolved");
    // A thread without a highlight between a space and a space or the line end takes that space with it.
    const tidy = !t.mark && src[t.start - 1] === " " && /^( |\n|$)/.test(src.slice(t.end, t.end + 1)) ? 1 : 0;
    return { src: src.slice(0, t.start - tidy) + (t.mark ? src.slice(t.mark[0], t.mark[1]) : "") + src.slice(t.end), exact: true };
  }
  return fail("unknown edit");
}
