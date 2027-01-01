// Comments in CriticMarkup: {==highlighted text==}{>>@author: comment<<}{>>@other: reply<<}, or
// {>>comment<<} alone at a point. Adjacent comments form one thread. Suggested edits are the other
// CriticMarkup marks, {++new++}, {--old--} and {~~old~>new~~}, shown as tracked changes (old struck,
// new underlined); a thread after one is its discussion, as after a highlight. The thread is emitted twice:
// inline after the highlight (a card floated into the right margin on wide pages) and after the
// enclosing block (a card below it on narrow pages and in the VS Code preview); the stylesheet
// shows one of the two, so the layout needs no script.

import type MarkdownIt from "markdown-it";
import { type Ctx, type Thread, esc } from "./types.js";

/** `@name:` at the start of a comment: its author. */
export const AUTHOR = /^@([\w.-]+):[ \t]*/;

/** Whether a thread calls the agent that waits (mdplus comments --wait): a comment starts with
 *  `/agent`, and nobody but its author has written after it. */
export const calls = (t: Thread) => t.comments.some((c, i) => /^\/agent(?!\S)/i.test(c.text) && t.comments.slice(i + 1).every((d) => d.by === c.by));
/** Authors get one of five colours, by name, so a name has the same colour in every note. */
const hue = (by: string) => [...by].reduce((n, c) => n + c.charCodeAt(0), 0) % 5;

/** What a mark is: a highlight {==text==}, or a suggested edit: an insertion {++new++}, a deletion
 *  {--old--} or a substitution {~~old~>new~~}. */
export type MarkKind = "hl" | "ins" | "del" | "sub";
const CLOSE: Record<string, [MarkKind, string]> = { "==": ["hl", "==}"], "++": ["ins", "++}"], "--": ["del", "--}"], "~~": ["sub", "~~}"] };

export interface Scan {
  mark: [number, number] | null;      // the mark's contents (for a substitution, old~>new)
  kind: MarkKind | null;
  old: [number, number] | null;       // a suggestion's text to go (deletion, substitution)
  neu: [number, number] | null;       // and to come (insertion, substitution)
  comments: [number, number][];
  end: number;
}

/** The mark and comments that start at `start`: the ranges of their contents, and the end. */
export function scanThread(src: string, start: number, max: number): Scan | null {
  if (src.charCodeAt(start) !== 0x7b /* { */) return null;
  let pos = start, mark: [number, number] | null = null, kind: MarkKind | null = null, old: [number, number] | null = null, neu: [number, number] | null = null;
  const open = CLOSE[src.slice(start + 1, start + 3)];
  if (open) {
    const end = src.indexOf(open[1], start + 3);
    if (end === -1 || end + 3 > max) return null;
    mark = [start + 3, end]; kind = open[0]; pos = end + 3;
    if (kind === "sub") {
      const arrow = src.indexOf("~>", start + 3);
      if (arrow === -1 || arrow >= end) return null;   // {~~text~~} is no suggestion
      old = [start + 3, arrow]; neu = [arrow + 2, end];
      // An empty half: {~~x~>~~} deletes, {~~~>y~~} inserts.
      if (!src.slice(neu[0], neu[1]).trim()) { kind = "del"; neu = null; }
      else if (!src.slice(old[0], old[1]).trim()) { kind = "ins"; old = null; }
    } else if (kind === "del") old = mark;
    else if (kind === "ins") neu = mark;
  } else if (!src.startsWith(">>", start + 1)) return null;
  const comments: [number, number][] = [];
  while (src.startsWith("{>>", pos)) {
    const end = src.indexOf("<<}", pos + 3);
    if (end === -1 || end + 3 > max) break;
    comments.push([pos + 3, end]); pos = end + 3;
  }
  return mark || comments.length ? { mark, kind, old, neu, comments, end: pos } : null;
}

/** The verb a suggestion's card shows after its first author. */
export const VERB: Record<string, string> = { ins: "suggests inserting", del: "suggests deleting", sub: "suggests a replacement" };

// ---------- threads on a whole block ----------
// A display takes threads after its closing $$, a ::: block on its opening line, a figure after its
// image, a table at the end of its caption line, in any order with the label: `$$ {#eq:a} {>>@awni: ...<<}`. They never enter the TeX or the block's title. Each
// `{>>...<<}` run is a thread (adjacent comments are its replies); highlights are not allowed here.

const LABEL_AT = /^\{#([\w:.-]+)\}/;

/** Text that is only whitespace, at most one {#label} and threads: the label and the threads. */
export function blockSuffix(s: string): { label?: string; threads: string[] } | null {
  const threads: string[] = [];
  let label: string | undefined, i = 0;
  for (;;) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) return { label, threads };
    const l = label ? null : LABEL_AT.exec(s.slice(i));
    if (l) { label = l[1]; i += l[0].length; continue; }
    const t = scanThread(s, i, s.length);
    if (!t || t.mark || !t.comments.length) return null;
    threads.push(s.slice(i, t.end)); i = t.end;
  }
}

/** A ::: line's parameters without the threads at their end (a label among them stays). */
export function splitThreads(info: string): { info: string; threads: string[] } {
  for (let k = info.indexOf("{>>"); k !== -1; k = info.indexOf("{>>", k + 1)) {
    if (/(==|\+\+|--|~~|<<)\}$/.test(info.slice(0, k))) continue;   // the comment of a highlight or suggestion, or a reply
    const s = blockSuffix(info.slice(k));
    if (s?.threads.length) return { info: info.slice(0, k).trimEnd() + (s.label ? ` {#${s.label}}` : ""), threads: s.threads };
  }
  return { info, threads: [] };
}

/** Inline tokens that are only threads without highlights (point comments) and blanks, at least one:
 *  what may follow a figure's image and label for threads on the whole figure. */
export function onlyThreads(kids: any[]): boolean {
  let threads = 0, depth = 0;
  for (let k = 0; k < kids.length; k++) {
    const c = kids[k];
    if (depth) { if (c.type === "mdplus_cm_thread_open") depth++; else if (c.type === "mdplus_cm_thread_close") depth--; continue; }
    if (c.type === "mdplus_cm_thread_open") { threads++; depth = 1; }
    else if (c.type === "mdplus_cm_open") { if (!/cm-point/.test(c.attrGet("class") ?? "") || kids[++k]?.type !== "mdplus_cm_close") return false; }
    else if (!((c.type === "text" && !c.content.trim()) || c.type === "softbreak")) return false;
  }
  return threads > 0;
}

/** An anchor: a div without height just before a block, whose cards float into the margin, in one box:
 *  a float of its own for each would push down the head of an open proof, a float after them. */
function anchor(state: any, inline: any, level: number): any[] {
  const open = new state.Token("mdplus_cm_anchor_open", "div", 1), close = new state.Token("mdplus_cm_anchor_close", "div", -1);
  open.block = close.block = true; open.level = close.level = level; inline.level = level + 1;
  return [open, inline, close];
}
/** The anchor that holds the threads on a whole block, which is marked for its highlight. */
function anchorTokens(state: any, inline: any, block: any): any[] {
  inline.meta = { blockThread: true, block };
  block.attrJoin("class", "cm-on");
  return anchor(state, inline, block.level);
}

// Before inline parsing: a block with threads gets, just before it, an anchor holding them as an
// inline token on the line they are written on, so they are parsed, listed and edited like any
// other thread. The block is marked (cm-on) for its highlight.
function blockThreads(state: any) {
  if (state.inlineMode) return;
  const tokens: any[] = state.tokens, hide = (state.env?.mdplus as Ctx | undefined)?.settings.comments === "hide";
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    let threads: string[], line: number;
    if (t.type === "mdplus_math_block" && t.meta?.threads?.length && t.map) { threads = t.meta.threads; line = t.map[1] - 1; }
    else if (t.type === "capfig_open" && t.meta?.threads?.length) { threads = t.meta.threads; line = t.meta.threadLine; }   // structure.ts
    else if (t.type === "container_mdplus_open" && t.map && t.info.includes("{>>")) {
      const s = splitThreads(t.info);
      if (!s.threads.length) continue;
      t.info = s.info; threads = s.threads; line = t.map[0];
    } else continue;
    if (hide) continue;
    const inline = new state.Token("inline", "", 0);
    Object.assign(inline, { content: threads.join(" "), map: [line, line + 1], children: [] });
    tokens.splice(i, 0, ...anchorTokens(state, inline, t));
    i += 3;
  }
}

// After inline parsing: a figure's threads (structure.ts found them after its image) move into an
// anchor between the image and the caption, so their cards sit level with the caption. The anchor's
// inline token keeps the image line's source, which places the threads on their line.
function figureThreads(state: any) {
  const tokens: any[] = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== "figure_open" || !t.meta?.threadKids) continue;
    const src = tokens[i + 1], inline = new state.Token("inline", "", 0);
    Object.assign(inline, { content: src.content, map: src.map, children: t.meta.threadKids });
    delete t.meta.threadKids;
    tokens.splice(i + 2, 0, ...anchorTokens(state, inline, t));
  }
}

// After inline parsing: the threads in a callout's or a ::: block's title move into an anchor just
// before it; their marks stay in the title. A callout's title is a flex box, which would grow to hold
// a card floated inside it, and in one that folds (a proof too) it is the <summary>, where a click on
// a card would toggle it. A ::: block's title is in its head, at the start of its first paragraph.
function titleThreads(state: any) {
  const tokens: any[] = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    const block = tokens[i], callout = block.type === "callout_open", title = tokens[i + 2];
    if (!callout && !(block.type === "container_mdplus_open" && title?.children?.[0]?.type === "mdplus_head_open")) continue;
    const cards: any[] = [], rest: any[] = [];
    let on = false, inTitle = true;
    for (const c of title.children ?? []) {
      if (c.type === "mdplus_head_close") inTitle = false;
      if (inTitle && c.type === "mdplus_cm_thread_open") on = true;
      (on ? cards : rest).push(c);
      if (c.type === "mdplus_cm_thread_close") on = false;
    }
    if (!cards.length) continue;
    title.children = rest;
    const inline = new state.Token("inline", "", 0), map = callout ? title.map : block.map && [block.map[0], block.map[0] + 1];
    Object.assign(inline, { content: block.meta.title, map, children: cards, meta: callout ? { callout: block } : { titleOf: block } });
    // With threads on the whole block, in their anchor, before them, as in the source (marked, since
    // only the others go with the head).
    if (tokens[i - 2]?.meta?.block === block) {
      for (const c of cards) if (c.type === "mdplus_cm_thread_open") c.attrJoin("class", "cm-title");
      inline.level = block.level + 1; tokens.splice(i - 2, 0, inline); i++;
    }
    else { tokens.splice(i, 0, ...anchor(state, inline, block.level)); i += 3; }
  }
}

/** Where the copy of a callout title's threads goes for narrow pages: after the title, or after the
 *  whole callout when it folds (closed, it would hide them). */
function belowCallout(tokens: any[], callout: any): number {
  const at = tokens.indexOf(callout);
  return callout.meta.fold ? tokens.findIndex((t, k) => k > at && t.type === "callout_close" && t.meta === callout.meta) : at + 3;
}

/** Where a block thread's copy goes for narrow pages: after the display; after a block's head
 *  paragraph; after the whole block for a proof (its last paragraph keeps the tombstone, which
 *  wants to be its last child) and when it folds (its head is a <summary>). */
function belowBlock(tokens: any[], b: number): number {
  const close = { figure_open: "figure_close", capfig_open: "capfig_close" }[tokens[b].type as string];
  if (close) { while (b < tokens.length - 1 && tokens[b].type !== close) b++; return b; }   // after the figure or table
  if (tokens[b].type !== "container_mdplus_open") return b;
  let c = b + 1;
  for (let depth = 1; c < tokens.length; c++) {
    if (tokens[c].type === "container_mdplus_open") depth++;
    else if (tokens[c].type === "container_mdplus_close" && --depth === 0) break;
  }
  if (!tokens[b].meta?.fold && tokens[b].meta?.kind !== "proof" && tokens[b + 1]?.type === "paragraph_open" && tokens[b + 3]?.type === "paragraph_close") return b + 3;
  return c;
}

/** Source text as written: without comments and marks, and with a suggestion's old text. */
export function sourceAsWritten(s: string): string {
  let out = "";
  for (let i = 0; i < s.length;) {
    const t = scanThread(s, i, s.length), keep = t && (t.kind === "hl" ? t.mark : t.old);
    out += t ? (keep ? sourceAsWritten(s.slice(...keep)) : "") : s[i];
    i = t ? t.end : i + 1;
  }
  return out;
}

/** How `mdplus comments` names a block a thread is on. */
function blockName(t: any): string {
  if (t.type === "mdplus_math_block") {
    const tex = t.content.trim().replace(/\s+/g, " ");
    return `${t.meta?.num ? `(${t.meta.num}) ` : ""}$$${tex.length > 60 ? tex.slice(0, 60) + "…" : tex}$$`;
  }
  const m = t.meta ?? {}, short = (s: string) => (s.length > 60 ? s.slice(0, 60) + "…" : s);
  if (t.type === "figure_open") return `Figure${m.num ? ` ${m.num}` : ""} (${short(m.img?.content ?? "")})`;
  if (t.type === "capfig_open") return `${m.kind === "fig" ? "Figure" : "Table"}${m.num ? ` ${m.num}` : ""}${m.caption ? ` (${short(m.caption)})` : ""}`;
  const title = sourceAsWritten(m.title ?? "").trim();
  return `${m.kind ? m.kind[0].toUpperCase() + m.kind.slice(1) : "Block"}${m.num ? ` ${m.num}` : ""}${title ? ` (${title})` : ""}`;
}

/** Why a suggestion mark starting here is not one, if it is not: for `mdplus check`. */
function badMark(src: string, start: number, max: number): string | null {
  const open = src[start] === "{" && CLOSE[src.slice(start + 1, start + 3)];
  if (!open || open[0] === "hl") return null;
  const end = src.indexOf(open[1], start + 3);
  if (end === -1 || end + 3 > max) return `{${src.slice(start + 1, start + 3)} is not closed by ${open[1]} in its paragraph (a suggestion cannot cross a blank line)`;
  if (open[0] === "sub" && !src.slice(start + 3, end).includes("~>")) return "{~~…~~} without ~> is no suggestion: write {~~old~>new~~} (it shows as struck-through text)";
  return null;
}

function commentRule(state: any, silent: boolean): boolean {
  const src: string = state.src, start: number = state.pos, max: number = state.posMax;
  const found = scanThread(src, start, max);
  if (!found) {
    // Noted with the inline text it is in; below() turns it into a warning on its line.
    const why = silent ? null : badMark(src, start, max), env = state.env;
    if (why && env?.mdplus) (env.mdplusBad ??= []).push({ src, pos: start, why });
    return false;
  }
  const { mark, kind, old, neu, comments, end: pos } = found;
  // Inside a comment's text or a mark's, a mark is only drawn: it has no card of its own.
  const nested = state.mdplusNest > 0;
  // mdplusStart: where the text starts, which is where a citation or reference may (see refs.ts).
  const inner = (a: number, b: number) => {
    const outer = state.mdplusStart;
    state.pos = state.mdplusStart = a; state.posMax = b; state.mdplusNest = (state.mdplusNest ?? 0) + 1;
    state.md.inline.tokenize(state);
    state.mdplusNest--; state.mdplusStart = outer;
  };
  if (!silent && (state.env?.mdplus as Ctx | undefined)?.settings.comments === "hide") {
    // comments: hide gives a clean page: the highlighted text stays, as plain text, and suggestions
    // show the text as written (as if rejected): a deletion's or substitution's old text, no insertion.
    const keep = kind === "hl" ? mark : old;
    if (keep) inner(keep[0], keep[1]);
  } else if (!silent) {
    const by = comments.map(([a, b]) => AUTHOR.exec(src.slice(a, b)));
    const sg = kind && kind !== "hl";
    const open = state.push("mdplus_cm_open", "mark", 1);
    open.attrSet("class", mark ? (sg ? "cm sg" : "cm") : "cm cm-point");
    if (sg) open.attrSet("data-k", kind!);
    if (by[0]) open.attrSet("data-a", String(hue(by[0][1])));   // the highlight takes its thread's author colour
    if (kind === "hl") inner(mark![0], mark![1]);
    // A suggestion: the old text struck, the new text underlined.
    for (const [part, tag, cls] of [[old, "del", "sg-old"], [neu, "ins", "sg-new"]] as const) {
      if (!part) continue;
      state.push(`mdplus_cm_${tag}_open`, tag, 1).attrSet("class", cls);
      inner(part[0], part[1]);
      state.push(`mdplus_cm_${tag}_close`, tag, -1);
    }
    state.push("mdplus_cm_close", "mark", -1);
    // A suggestion has a card even without comments (unsigned, as in hand-written CriticMarkup):
    // its header alone, so it can be accepted, rejected or replied to.
    if (comments.length || (sg && !nested)) {
      const thread = state.push("mdplus_cm_thread_open", "span", 1);
      thread.attrSet("class", sg ? "cm-thread sg-thread" : "cm-thread");
      if (by[0]) thread.attrSet("data-a", String(hue(by[0][1])));
      const text = (r: [number, number] | null) => (r ? src.slice(r[0], r[1]) : "");
      thread.meta = {
        mark: open, pos: start, anchor: kind === "hl" ? text(mark) : sg ? text(old) || text(neu) : "", head: src.slice(start, pos).split("\n")[0],
        sg: sg ? { kind, old: text(old), new: text(neu) } : undefined,
        comments: comments.map(([a, b], i) => ({ by: by[i]?.[1] ?? "", text: src.slice(a + (by[i]?.[0].length ?? 0), b).trim().replace(/\s+/g, " ") })),
      };
      // serve: a suggestion's texts in source, for Edit on the page.
      if (sg && (state.env?.mdplus as Ctx | undefined)?.sourceMap) { thread.attrSet("data-old", text(old)); thread.attrSet("data-new", text(neu)); }
      if (!comments.length) state.push("mdplus_cm_head", "", 0).meta = { verb: VERB[kind!] };
      comments.forEach(([a, b], i) => {
        const c = state.push("mdplus_cm_c_open", "span", 1);
        c.attrSet("class", "cm-c");
        if (by[i]) { c.attrSet("data-a", String(hue(by[i]![1]))); c.meta = { by: by[i]![1] }; }
        if (sg && i === 0) c.meta = { ...c.meta, verb: VERB[kind!] };   // "awni suggests a replacement"
        // serve: the comment's source, for Edit on the page (the card shows it rendered).
        if ((state.env?.mdplus as Ctx | undefined)?.sourceMap) c.attrSet("data-src", thread.meta.comments[i].text);
        inner(a + (by[i]?.[0].length ?? 0), b);
        state.push("mdplus_cm_c_close", "span", -1);
      });
      state.push("mdplus_cm_thread_close", "span", -1);
    }
  }
  state.pos = pos; state.posMax = max;
  return true;
}

// Copies each block's threads into a block placed after it (after the table, for a table cell),
// and records them with their source line for `mdplus comments`.
function below(state: any) {
  if (state.inlineMode) return;
  const tokens: any[] = state.tokens, ctx: Ctx | undefined = state.env?.mdplus;
  figureThreads(state);
  titleThreads(state);
  for (let i = tokens.length - 1; i >= 0; i--) {
    let kids: any[] | null = tokens[i].type === "inline" ? tokens[i].children : null;
    if (!kids?.some((c) => c.type === "mdplus_cm_thread_open")) continue;
    // A block's threads: no point marks (the block is the anchor), and the block names the thread.
    const onBlock = tokens[i].meta?.blockThread ? tokens.indexOf(tokens[i].meta.block) : -1;
    if (onBlock >= 0) kids = tokens[i].children = kids.filter((c) => c.type !== "mdplus_cm_open" && c.type !== "mdplus_cm_close");
    const copy: any[] = [], found: any[] = [];
    for (let k = 0, on = false; k < kids!.length; k++) {
      if (kids![k].type === "mdplus_cm_thread_open") {
        on = true;
        const { pos, anchor, head, comments, mark, sg } = kids![k].meta;
        let m = i;   // a table cell's text has no line of its own: its row has
        while (m > 0 && !tokens[m].map) m--;
        const line = (tokens[m].map?.[0] ?? 0) + tokens[i].content.slice(0, pos).split("\n").length;
        found.push({ line, anchor: onBlock >= 0 ? blockName(tokens[onBlock]) : anchor, head, comments, ...(sg ? { sg } : {}), token: kids![k], mark: onBlock >= 0 ? null : mark, block: onBlock >= 0 ? tokens[onBlock] : null, late: onBlock >= 0 && tokens[onBlock].type === "capfig_open" });
      }
      if (on) copy.push(kids![k]);
      if (kids![k].type === "mdplus_cm_thread_close") on = false;
    }
    ctx?.threads.unshift(...found);   // blocks are visited last to first
    const titled = tokens[i].meta?.titleOf;
    let j = onBlock >= 0 ? belowBlock(tokens, onBlock) : titled ? belowBlock(tokens, tokens.indexOf(titled)) : tokens[i].meta?.callout ? belowCallout(tokens, tokens[i].meta.callout) : Math.min(i + 1, tokens.length - 1);
    const cell = onBlock < 0 && /^t[dh]_close$/.test(tokens[j].type);
    if (cell) while (j < tokens.length - 1 && tokens[j].type !== "table_close") j++;
    const t = new state.Token("mdplus_cm_below", "div", 0);
    t.block = true; t.children = copy; t.meta = { cell, block: onBlock >= 0 };
    tokens.splice(j + 1, 0, t);
  }
  if (!ctx) return;
  // Suggestion marks that are not ones (commentRule noted them with their text): warnings.
  const bad: { src: string; pos: number; why: string }[] = state.env.mdplusBad ?? [], seen = new Set<string>();
  if (bad.length) for (let i = 0; i < tokens.length; i++) {
    // The anchor of a title's or a figure's threads has the text of another token. A ::: block's
    // title, run into its head, has none left: the block has its text.
    const t = tokens[i], box = t.type === "container_mdplus_open";
    if (!box && (t.type !== "inline" || t.meta?.callout || t.meta?.titleOf || t.meta?.block?.type === "figure_open")) continue;
    const text = box ? t.meta?.title : t.content;
    let m = i;
    while (m > 0 && !tokens[m].map) m--;
    for (const b of bad) {
      if (b.src !== text || seen.has(`${i}:${b.pos}`)) continue;   // (the rule may see a place twice)
      seen.add(`${i}:${b.pos}`);
      ctx.diags.push({ level: "warning", message: b.why, line: (tokens[m].map?.[0] ?? 0) + b.src.slice(0, b.pos).split("\n").length });
    }
  }
  delete state.env.mdplusBad;
  // Within a line, those on a whole table or figure come last, as in its caption line.
  ctx.threads.sort((a: any, b: any) => a.line - b.line || +a.late - +b.late);
  // Each thread carries its number, as does its highlight (a block lists the numbers of all its
  // threads, and takes the author colour of its first): the page links a highlight to whichever
  // copy of its card shows (comments-hover.js), and serve edits a thread by its number.
  ctx.threads.forEach((t: any, n) => {
    t.token.attrSet("data-t", String(n));
    t.mark?.attrSet("data-t", String(n));
    t.block?.attrSet("data-t", t.block.attrGet("data-t") ? `${t.block.attrGet("data-t")} ${n}` : String(n));
    if (t.block && !t.block.attrGet("data-a") && t.token.attrGet("data-a")) t.block.attrSet("data-a", t.token.attrGet("data-a"));   // its first thread's colour
    delete t.token; delete t.mark; delete t.block; delete t.late;
  });
  // serve: text blocks carry their source lines, for edits from the page.
  // Displays and ::: blocks get theirs too, for a comment on the whole block (data-lb on a ::: block,
  // which holds text blocks of its own: the panel's scroll sync reads data-l and wants no nesting).
  if (ctx.sourceMap) for (const t of tokens) {
    if (t.type === "mdplus_math_block" && t.map) t.attrSet("data-l", `${t.map[0]},${t.map[1]}`);
    if (t.type === "container_mdplus_open" && t.map) t.attrSet("data-lb", `${t.map[0]},${t.map[1]}`);
    // A figure's image line, a table's caption line: where a thread on the whole of it goes.
    if (t.type === "figure_open" && t.map) t.attrSet("data-lb", `${t.map[0]},${t.map[1]}`);
    if (t.type === "capfig_open" && t.meta?.capMap) t.attrSet("data-lb", `${t.meta.capMap[0]},${t.meta.capMap[1]}`);
  }
  if (ctx.sourceMap) for (let i = 1; i < tokens.length; i++) {
    const map = tokens[i].type === "inline" ? tokens[i].map : null, open = tokens[i - 1];
    if (!map || !/^(paragraph|heading)_open$/.test(open.type)) continue;
    const at = !open.hidden ? open : tokens[i - 2]?.type === "list_item_open" ? tokens[i - 2] : null;   // a tight list item has no <p>
    at?.attrSet("data-l", `${map[0]},${map[1]}`);
  }
}

export function commentsPlugin(md: MarkdownIt) {
  md.inline.ruler.before("escape", "mdplus_comment", commentRule);
  // After the other block-level rules (table captions take their threads off in one of them).
  md.core.ruler.before("inline", "mdplus_block_threads", blockThreads);
  md.core.ruler.push("mdplus_comments_below", below);
  const r = md.renderer.rules;
  r.mdplus_cm_anchor_open = () => `<div class="cm-anchor"><div class="cm-cards">`;
  r.mdplus_cm_anchor_close = () => `</div></div>\n`;
  r.mdplus_cm_c_open = (tokens, idx, o, _env, self) => {
    const { by, verb } = tokens[idx].meta ?? {};
    // A suggestion's first comment names what it suggests after its author (alone, without one).
    const v = verb ? `<span class="sg-verb">${by ? verb : verb[0].toUpperCase() + verb.slice(1)}</span>` : "";
    return self.renderToken(tokens, idx, o) + (by || v ? `<b class="cm-by">${by ? esc(by) : ""}${by && v ? " " : ""}${v}</b>` : "");
  };
  r.mdplus_cm_head = (tokens, idx) => { const v: string = tokens[idx].meta.verb; return `<b class="cm-by"><span class="sg-verb">${v[0].toUpperCase() + v.slice(1)}</span></b>`; };
  r.mdplus_cm_below = (tokens, idx, o, env, self) =>
    `<div class="cm-below${tokens[idx].meta?.cell ? " cm-below-cell" : ""}${tokens[idx].meta?.block ? " cm-below-block" : ""}">${self.renderInline(tokens[idx].children ?? [], o, env)}</div>\n`;
}
