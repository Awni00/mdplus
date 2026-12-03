// Comments in CriticMarkup: {==highlighted text==}{>>@author: comment<<}{>>@other: reply<<}, or
// {>>comment<<} alone at a point. Adjacent comments form one thread. The thread is emitted twice:
// inline after the highlight (a card floated into the right margin on wide pages) and after the
// enclosing block (a card below it on narrow pages and in the VS Code preview); the stylesheet
// shows one of the two, so the layout needs no script.

import type MarkdownIt from "markdown-it";
import { type Ctx, esc } from "./types.js";

const AUTHOR = /^@([\w.-]+):[ \t]*/;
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
    if (!mark && by[0]) open.attrSet("data-a", String(hue(by[0][1])));
    if (mark) inner(mark[0], mark[1]);
    state.push("mdplus_cm_close", "mark", -1);
    if (comments.length) {
      const thread = state.push("mdplus_cm_thread_open", "span", 1);
      thread.attrSet("class", "cm-thread");
      if (by[0]) thread.attrSet("data-a", String(hue(by[0][1])));
      thread.meta = {
        pos: start, anchor: mark ? src.slice(mark[0], mark[1]) : "", head: src.slice(start, pos).split("\n")[0],
        comments: comments.map(([a, b], i) => ({ by: by[i]?.[1] ?? "", text: src.slice(a + (by[i]?.[0].length ?? 0), b).trim().replace(/\s+/g, " ") })),
      };
      comments.forEach(([a, b], i) => {
        const c = state.push("mdplus_cm_c_open", "span", 1);
        c.attrSet("class", "cm-c");
        if (by[i]) { c.attrSet("data-a", String(hue(by[i]![1]))); c.meta = { by: by[i]![1] }; }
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
  for (let i = tokens.length - 1; i >= 0; i--) {
    const kids: any[] | null = tokens[i].type === "inline" ? tokens[i].children : null;
    if (!kids?.some((c) => c.type === "mdplus_cm_thread_open")) continue;
    const copy: any[] = [];
    for (let k = 0, on = false; k < kids.length; k++) {
      if (kids[k].type === "mdplus_cm_thread_open") {
        on = true;
        const { pos, anchor, head, comments } = kids[k].meta;
        let m = i;   // a table cell's text has no line of its own: its row has
        while (m > 0 && !tokens[m].map) m--;
        const line = (tokens[m].map?.[0] ?? 0) + tokens[i].content.slice(0, pos).split("\n").length;
        ctx?.threads.push({ line, anchor, head, comments, token: kids[k] } as any);
      }
      if (on) copy.push(kids[k]);
      if (kids[k].type === "mdplus_cm_thread_close") on = false;
    }
    let j = Math.min(i + 1, tokens.length - 1);
    const cell = /^t[dh]_close$/.test(tokens[j].type);
    if (cell) while (j < tokens.length - 1 && tokens[j].type !== "table_close") j++;
    const t = new state.Token("mdplus_cm_below", "div", 0);
    t.block = true; t.children = copy; t.meta = { cell };
    tokens.splice(j + 1, 0, t);
  }
  if (!ctx) return;
  ctx.threads.sort((a, b) => a.line - b.line);   // blocks are visited last to first
  // serve: threads carry their number and text blocks their source lines, for edits from the page.
  ctx.threads.forEach((t: any, n) => { if (ctx.sourceMap) t.token.attrSet("data-t", String(n)); delete t.token; });
  if (ctx.sourceMap) for (let i = 1; i < tokens.length; i++) {
    const map = tokens[i].type === "inline" ? tokens[i].map : null, open = tokens[i - 1];
    if (!map || !/^(paragraph|heading)_open$/.test(open.type)) continue;
    const at = !open.hidden ? open : tokens[i - 2]?.type === "list_item_open" ? tokens[i - 2] : null;   // a tight list item has no <p>
    at?.attrSet("data-l", `${map[0]},${map[1]}`);
  }
}

export function commentsPlugin(md: MarkdownIt) {
  md.inline.ruler.before("escape", "mdplus_comment", commentRule);
  md.core.ruler.push("mdplus_comments_below", below);
  const r = md.renderer.rules;
  r.mdplus_cm_c_open = (tokens, idx, o, _env, self) => {
    const by = tokens[idx].meta?.by;
    return self.renderToken(tokens, idx, o) + (by ? `<b class="cm-by">${esc(by)}</b>` : "");
  };
  r.mdplus_cm_below = (tokens, idx, o, env, self) =>
    `<div class="cm-below${tokens[idx].meta?.cell ? " cm-below-cell" : ""}">${self.renderInline(tokens[idx].children ?? [], o, env)}</div>\n`;
}
