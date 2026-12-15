// Comments in CriticMarkup: {==highlighted text==}{>>@author: comment<<}{>>@other: reply<<}, or
// {>>comment<<} alone at a point. Adjacent comments form one thread. The thread is emitted twice:
// inline after the highlight (a card floated into the right margin on wide pages) and after the
// enclosing block (a card below it on narrow pages and in the VS Code preview); the stylesheet
// shows one of the two, so the layout needs no script.

import type MarkdownIt from "markdown-it";
import { type Ctx, esc } from "./types.js";

/** `@name:` at the start of a comment: its author. */
export const AUTHOR = /^@([\w.-]+):[ \t]*/;
/** Authors get one of five colours, by name, so a name has the same colour in every note. */
const hue = (by: string) => [...by].reduce((n, c) => n + c.charCodeAt(0), 0) % 5;

/** The highlight and comments that start at `start`: the ranges of their contents, and the end. */
export function scanThread(src: string, start: number, max: number): { mark: [number, number] | null; comments: [number, number][]; end: number } | null {
  if (src.charCodeAt(start) !== 0x7b /* { */) return null;
  let pos = start, mark: [number, number] | null = null;
  if (src.startsWith("==", start + 1)) {
    const end = src.indexOf("==}", start + 3);
    if (end === -1 || end + 3 > max) return null;
    mark = [start + 3, end]; pos = end + 3;
  } else if (!src.startsWith(">>", start + 1)) return null;
  const comments: [number, number][] = [];
  while (src.startsWith("{>>", pos)) {
    const end = src.indexOf("<<}", pos + 3);
    if (end === -1 || end + 3 > max) break;
    comments.push([pos + 3, end]); pos = end + 3;
  }
  return mark || comments.length ? { mark, comments, end: pos } : null;
}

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
    if (/(==|<<)\}$/.test(info.slice(0, k))) continue;   // the comment of a highlight, or a reply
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

/** The anchor that holds a block's threads: an empty div whose cards float into the margin. */
function anchorTokens(state: any, inline: any, block: any): any[] {
  const open = new state.Token("mdplus_cm_anchor_open", "div", 1), close = new state.Token("mdplus_cm_anchor_close", "div", -1);
  open.block = close.block = true; open.level = close.level = block.level;
  inline.level = block.level + 1; inline.meta = { blockThread: true, block };
  block.attrJoin("class", "cm-on");
  return [open, inline, close];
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
    else if (t.type === "tablefig_open" && t.meta?.threads?.length) { threads = t.meta.threads; line = t.meta.threadLine; }   // structure.ts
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

/** Where a block thread's copy goes for narrow pages: after the display; after a block's head
 *  paragraph; after the whole block for a proof (its last paragraph keeps the tombstone, which
 *  wants to be its last child) and when it folds (its head is a <summary>). */
function belowBlock(tokens: any[], b: number): number {
  const close = { figure_open: "figure_close", tablefig_open: "tablefig_close" }[tokens[b].type as string];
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

/** How `mdplus comments` names a block a thread is on. */
function blockName(t: any): string {
  if (t.type === "mdplus_math_block") {
    const tex = t.content.trim().replace(/\s+/g, " ");
    return `${t.meta?.num ? `(${t.meta.num}) ` : ""}$$${tex.length > 60 ? tex.slice(0, 60) + "…" : tex}$$`;
  }
  const m = t.meta ?? {}, short = (s: string) => (s.length > 60 ? s.slice(0, 60) + "…" : s);
  if (t.type === "figure_open") return `Figure${m.num ? ` ${m.num}` : ""} (${short(m.img?.content ?? "")})`;
  if (t.type === "tablefig_open") return `Table${m.num ? ` ${m.num}` : ""}${m.caption ? ` (${short(m.caption)})` : ""}`;
  return `${m.kind ? m.kind[0].toUpperCase() + m.kind.slice(1) : "Block"}${m.num ? ` ${m.num}` : ""}${m.title ? ` (${m.title})` : ""}`;
}

function commentRule(state: any, silent: boolean): boolean {
  const src: string = state.src, start: number = state.pos, max: number = state.posMax;
  const found = scanThread(src, start, max);
  if (!found) return false;
  const { mark, comments, end: pos } = found;
  if (!silent && (state.env?.mdplus as Ctx | undefined)?.settings.comments === "hide") {
    // comments: hide gives a clean page: the highlighted text stays, as plain text.
    if (mark) { state.pos = mark[0]; state.posMax = mark[1]; state.md.inline.tokenize(state); }
  } else if (!silent) {
    const inner = (a: number, b: number) => { state.pos = a; state.posMax = b; state.md.inline.tokenize(state); };
    const by = comments.map(([a, b]) => AUTHOR.exec(src.slice(a, b)));
    const open = state.push("mdplus_cm_open", "mark", 1);
    open.attrSet("class", mark ? "cm" : "cm cm-point");
    if (by[0]) open.attrSet("data-a", String(hue(by[0][1])));   // the highlight takes its thread's author colour
    if (mark) inner(mark[0], mark[1]);
    state.push("mdplus_cm_close", "mark", -1);
    if (comments.length) {
      const thread = state.push("mdplus_cm_thread_open", "span", 1);
      thread.attrSet("class", "cm-thread");
      if (by[0]) thread.attrSet("data-a", String(hue(by[0][1])));
      thread.meta = {
        mark: open, pos: start, anchor: mark ? src.slice(mark[0], mark[1]) : "", head: src.slice(start, pos).split("\n")[0],
        comments: comments.map(([a, b], i) => ({ by: by[i]?.[1] ?? "", text: src.slice(a + (by[i]?.[0].length ?? 0), b).trim().replace(/\s+/g, " ") })),
      };
      comments.forEach(([a, b], i) => {
        const c = state.push("mdplus_cm_c_open", "span", 1);
        c.attrSet("class", "cm-c");
        if (by[i]) { c.attrSet("data-a", String(hue(by[i]![1]))); c.meta = { by: by[i]![1] }; }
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
  for (let i = tokens.length - 1; i >= 0; i--) {
    let kids: any[] | null = tokens[i].type === "inline" ? tokens[i].children : null;
    if (!kids?.some((c) => c.type === "mdplus_cm_thread_open")) continue;
    // A block's threads: no point marks (the block is the anchor), and the block names the thread.
    const onBlock = tokens[i].meta?.blockThread ? tokens.indexOf(tokens[i].meta.block) : -1;
    if (onBlock >= 0) kids = tokens[i].children = kids.filter((c) => c.type !== "mdplus_cm_open" && c.type !== "mdplus_cm_close");
    const copy: any[] = [];
    for (let k = 0, on = false; k < kids!.length; k++) {
      if (kids![k].type === "mdplus_cm_thread_open") {
        on = true;
        const { pos, anchor, head, comments, mark } = kids![k].meta;
        let m = i;   // a table cell's text has no line of its own: its row has
        while (m > 0 && !tokens[m].map) m--;
        const line = (tokens[m].map?.[0] ?? 0) + tokens[i].content.slice(0, pos).split("\n").length;
        ctx?.threads.push({ line, anchor: onBlock >= 0 ? blockName(tokens[onBlock]) : anchor, head, comments, token: kids![k], mark: onBlock >= 0 ? null : mark, block: onBlock >= 0 ? tokens[onBlock] : null } as any);
      }
      if (on) copy.push(kids![k]);
      if (kids![k].type === "mdplus_cm_thread_close") on = false;
    }
    let j = onBlock >= 0 ? belowBlock(tokens, onBlock) : Math.min(i + 1, tokens.length - 1);
    const cell = onBlock < 0 && /^t[dh]_close$/.test(tokens[j].type);
    if (cell) while (j < tokens.length - 1 && tokens[j].type !== "table_close") j++;
    const t = new state.Token("mdplus_cm_below", "div", 0);
    t.block = true; t.children = copy; t.meta = { cell, block: onBlock >= 0 };
    tokens.splice(j + 1, 0, t);
  }
  if (!ctx) return;
  ctx.threads.sort((a, b) => a.line - b.line);   // blocks are visited last to first
  // Each thread carries its number, as does its highlight (a block lists the numbers of all its
  // threads, and takes the author colour of its first): the page links a highlight to whichever
  // copy of its card shows (comments-hover.js), and serve edits a thread by its number.
  ctx.threads.forEach((t: any, n) => {
    t.token.attrSet("data-t", String(n));
    t.mark?.attrSet("data-t", String(n));
    t.block?.attrSet("data-t", t.block.attrGet("data-t") ? `${t.block.attrGet("data-t")} ${n}` : String(n));
    if (t.block && !t.block.attrGet("data-a") && t.token.attrGet("data-a")) t.block.attrSet("data-a", t.token.attrGet("data-a"));   // its first thread's colour
    delete t.token; delete t.mark; delete t.block;
  });
  // serve: text blocks carry their source lines, for edits from the page.
  // Displays and ::: blocks get theirs too, for a comment on the whole block (data-lb on a ::: block,
  // which holds text blocks of its own: the panel's scroll sync reads data-l and wants no nesting).
  if (ctx.sourceMap) for (const t of tokens) {
    if (t.type === "mdplus_math_block" && t.map) t.attrSet("data-l", `${t.map[0]},${t.map[1]}`);
    if (t.type === "container_mdplus_open" && t.map) t.attrSet("data-lb", `${t.map[0]},${t.map[1]}`);
    // A figure's image line, a table's caption line: where a thread on the whole of it goes.
    if (t.type === "figure_open" && t.map) t.attrSet("data-lb", `${t.map[0]},${t.map[1]}`);
    if (t.type === "tablefig_open" && t.meta?.capMap) t.attrSet("data-lb", `${t.meta.capMap[0]},${t.meta.capMap[1]}`);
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
  r.mdplus_cm_anchor_open = () => `<div class="cm-anchor">`;
  r.mdplus_cm_anchor_close = () => `</div>\n`;
  r.mdplus_cm_c_open = (tokens, idx, o, _env, self) => {
    const by = tokens[idx].meta?.by;
    return self.renderToken(tokens, idx, o) + (by ? `<b class="cm-by">${esc(by)}</b>` : "");
  };
  r.mdplus_cm_below = (tokens, idx, o, env, self) =>
    `<div class="cm-below${tokens[idx].meta?.cell ? " cm-below-cell" : ""}${tokens[idx].meta?.block ? " cm-below-block" : ""}">${self.renderInline(tokens[idx].children ?? [], o, env)}</div>\n`;
}
