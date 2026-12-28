// Math: $…$ and \(…\) inline; $$…$$ and \[…\] as blocks (or inline inside a paragraph);
// a trailing {#eq:key} labels a display, and comment threads may follow it there too (see
// comments.ts). KaTeX renders at build time; errors are reported with their line and the math is
// shown in red.

import katex from "katex";
import type MarkdownIt from "markdown-it";
import { blockSuffix } from "./comments.js";
import { checkWidth } from "./mathwidth.js";
import { type Ctx, diag, esc } from "./types.js";

// KaTeX can emit a self-closing <mspace/> inside <mo> (e.g. \kern in \mathop); there the HTML
// parser reads it as an unclosed element that swallows the rest of the page. Close it explicitly.
const closeMspace = (html: string) => html.replace(/<mspace([^>]*)\/>/g, "<mspace$1></mspace>");

// Warm processes (serve, VS Code) re-render mostly unchanged math: cache successful renders per
// macro set. ctx.mathKey is unset when the note defines macros itself, which disables the cache.
const cache = new Map<string, string>();
export const clearMathCache = () => cache.clear();

export function renderMath(ctx: Ctx | undefined, tex: string, display: boolean, line?: number, tag?: string): string {
  const src = tag ? `${tex}\\tag{${tag}}` : tex;
  const key = ctx?.mathKey ? `${ctx.mathKey}\u0000${display ? "D" : "I"}${src}` : null;
  const hit = key && cache.get(key);
  if (hit) return hit;
  const opts = { displayMode: display, macros: ctx?.macros ?? {}, throwOnError: true, strict: "ignore" as const, trust: false };
  try {
    const html = closeMspace(katex.renderToString(src, opts));
    if (key) { if (cache.size > 20000) cache.clear(); cache.set(key, html); }
    return html;
  } catch (e: any) {
    const short = tex.trim().replace(/\s+/g, " ");
    if (ctx) diag(ctx, "error", `${e.rawMessage ?? e.message} in $${short.length > 70 ? short.slice(0, 70) + "…" : short}$`, line);
    try { return closeMspace(katex.renderToString(src, { ...opts, throwOnError: false })); }
    catch { return `<span class="katex-error">${esc(tex)}</span>`; }
  }
}

function mathBlock(state: any, startLine: number, endLine: number, silent: boolean): boolean {
  let pos = state.bMarks[startLine] + state.tShift[startLine];
  const max = state.eMarks[startLine];
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const open = state.src.slice(pos, pos + 2);
  if (open !== "$$" && open !== "\\[") return false;
  const close = open === "$$" ? "$$" : "\\]";
  pos += 2;
  let line = startLine, content = "", rest = "";
  let text = state.src.slice(pos, max);
  for (;;) {
    const at = text.indexOf(close);
    if (at !== -1) { content += text.slice(0, at); rest = text.slice(at + 2); break; }
    content += text + "\n";
    if (++line >= endLine) return false;
    if (state.sCount[line] < state.blkIndent && state.isEmpty(line) === false && state.sCount[line] < state.blkIndent) return false;
    text = state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
  }
  const after = blockSuffix(rest);   // a label and threads
  if (!after) return false;          // other text after the closing $$: leave it to the inline rule
  if (silent) return true;
  const token = state.push("mdplus_math_block", "math", 0);
  token.block = true;
  token.content = content;
  token.map = [startLine, line + 1];
  token.meta = { label: after.label, threads: after.threads };
  state.line = line + 1;
  return true;
}

function mathInline(state: any, silent: boolean): boolean {
  const src: string = state.src, start: number = state.pos;
  const c = src[start];
  if (c !== "$" && c !== "\\") return false;
  let display = false, tex: string, end: number;
  if (c === "\\") {
    const n = src[start + 1];
    if (n !== "(" && n !== "[") return false;
    const close = n === "(" ? "\\)" : "\\]";
    const at = src.indexOf(close, start + 2);
    if (at === -1) return false;
    display = n === "[";
    tex = src.slice(start + 2, at); end = at + 2;
  } else if (src[start + 1] === "$") {
    const at = src.indexOf("$$", start + 2);
    if (at === -1) return false;
    display = true; tex = src.slice(start + 2, at); end = at + 2;
  } else {
    // Pandoc's rule: no space after the opening $, none before the closing $, no digit after it.
    if (!src[start + 1] || /\s/.test(src[start + 1])) return false;
    let j = start + 1;
    for (; j < src.length; j++) {
      if (src[j] === "\\") { j++; continue; }
      if (src[j] === "`") { j = src.length; break; } // never run into a code span
      if (src[j] === "$" && !/\s/.test(src[j - 1]) && !/\d/.test(src[j + 1] ?? "")) break;
    }
    if (j >= src.length) return false;
    tex = src.slice(start + 1, j); end = j + 1;
  }
  if (!silent) {
    const t = state.push(display ? "mdplus_math_display" : "mdplus_math_inline", "math", 0);
    t.content = tex;
    t.meta = { pos: start };
  }
  state.pos = end;
  return true;
}

// An inline formula and the punctuation directly after it (, . ; : ! ? … and closing brackets) go in one
// <span class="nb">, which CSS keeps on one line: the formula is an inline box, so a line could
// otherwise break after it and start with the comma. The span adds no text, so copies are unchanged.
function keepPunctuation(state: any) {
  for (const block of state.tokens) {
    const kids: any[] | null = block.type === "inline" ? block.children : null;
    if (!kids?.some((k) => k.type === "mdplus_math_inline")) continue;
    const out: any[] = [];
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i], next = kids[i + 1];
      const m = k.type === "mdplus_math_inline" && next?.type === "text" ? /^[,.;:!?…)\]]+/.exec(next.content) : null;
      if (!m) { out.push(k); continue; }
      const punct = new state.Token("text", "", 0);
      punct.content = m[0];
      next.content = next.content.slice(m[0].length);
      out.push(new state.Token("mdplus_nb_open", "span", 1), k, punct, new state.Token("mdplus_nb_close", "span", -1));
      if (!next.content) i++;
    }
    block.children = out;
  }
}

export function mathPlugin(md: MarkdownIt) {
  // After the text is final (linkify, quotes), before the rules that read a paragraph's last tokens.
  md.core.ruler.push("mdplus_math_punct", keepPunctuation);
  md.renderer.rules.mdplus_nb_open = () => `<span class="nb">`;
  md.renderer.rules.mdplus_nb_close = () => "</span>";
  md.block.ruler.before("fence", "mdplus_math_block", mathBlock, { alt: ["paragraph", "reference", "blockquote", "list"] });
  md.inline.ruler.before("escape", "mdplus_math_inline", mathInline);
  const ctxOf = (env: any): Ctx | undefined => env?.mdplus;
  md.renderer.rules.mdplus_math_inline = (tokens, idx, _o, env) => renderMath(ctxOf(env), tokens[idx].content, false, tokens[idx].meta?.line);
  md.renderer.rules.mdplus_math_display = (tokens, idx, _o, env) => {
    checkWidth(ctxOf(env), tokens[idx].content, tokens[idx].meta?.line, false);
    return `<span class="math-display">${renderMath(ctxOf(env), tokens[idx].content, true, tokens[idx].meta?.line)}</span>`;
  };
  md.renderer.rules.mdplus_math_block = (tokens, idx, _o, env) => {
    const t = tokens[idx];
    // id, then the source lines (serve, VS Code panel); cm-on: the display has comment threads.
    const lines = t.attrGet("data-l"), on = t.attrGet("class") === "cm-on" ? " cm-on" : "";
    const attrs = `${t.meta?.label ? ` id="${esc(t.meta.label)}"` : ""}${lines ? ` data-l="${esc(lines)}"` : ""}${t.attrGet("data-t") ? ` data-t="${t.attrGet("data-t")}"` : ""}${t.attrGet("data-a") ? ` data-a="${t.attrGet("data-a")}"` : ""}`;
    const num: string | undefined = t.meta?.num, line = t.map ? t.map[0] + 1 : undefined;
    // A number goes beside the formula rather than in it (\tag), so it stays in view when a wide
    // formula scrolls. A display with its own \tag keeps KaTeX's (which reports the clash).
    const beside = !!num && !/\\tag\b/.test(t.content);
    checkWidth(ctxOf(env), t.content, line, beside);   // before the render: a \newcommand in it is then still new
    if (!beside) return `<div class="math-display${on}"${attrs}>${renderMath(ctxOf(env), t.content, true, line, num)}</div>\n`;
    return `<div class="math-display numbered${on}"${attrs}><div class="math-body">${renderMath(ctxOf(env), t.content, true, line)}</div><span class="eqno">(${esc(num)})</span></div>\n`;
  };
}
