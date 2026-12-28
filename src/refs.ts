// @type:key cross-references (cleveref style) and Pandoc citations: @key, @key [Thm. 6],
// [@a; see @b, p. 3], [-@key]. Labels and citations are collected before rendering, so forward references work.

import type MarkdownIt from "markdown-it";
import { formatEntry, shortAuthors, year } from "./bib.js";
import { renderMath } from "./math.js";
import { TYPES, renderLinkText } from "./structure.js";
import { type Ctx, type Label, type TipKind, diag, esc, renderInline } from "./types.js";

interface Item { key: string; suppress: boolean; prefix: string; locator: string }
const KEY = /^[A-Za-z0-9_](?:\w|[:.#$%&\-+?<>~/](?=\w))*/;
const isRef = (key: string) => TYPES.includes(key.slice(0, key.indexOf(":")));
const ctxOf = (env: any): Ctx | undefined => env?.mdplus;

function parseItem(s: string): Item | null {
  const m = /^\s*(.*?)(-?)@/.exec(s);
  if (!m || (m[1] && !/\s$/.test(m[1]))) return null;
  const rest = s.slice(m[0].length), k = KEY.exec(rest);
  if (!k) return null;
  const tail = rest.slice(k[0].length).trim();
  if (tail && !tail.startsWith(",")) return null;
  return { key: k[0], suppress: m[2] === "-", prefix: m[1].trim(), locator: tail.replace(/^,\s*/, "") };
}

function citeRule(state: any, silent: boolean): boolean {
  const src: string = state.src, pos: number = state.pos;
  if (src[pos] === "[") {
    const end = src.indexOf("]", pos);
    if (end === -1 || end >= state.posMax || src.slice(pos + 1, end).includes("[") || /^[([]/.test(src[end + 1] ?? "")) return false;
    const items = src.slice(pos + 1, end).split(";").map(parseItem);
    if (!items.length || items.some((x) => !x)) return false;
    if (!silent) { const t = state.push("mdplus_ref", "", 0); t.meta = { items, bracket: true }; }
    state.pos = end + 1;
    return true;
  }
  // A mark's text ({==@key==}, see comments.ts) starts a citation as the start of a paragraph does.
  if (src[pos] !== "@" || (pos > 0 && pos !== state.mdplusStart && !/[\s(]/.test(src[pos - 1]))) return false;
  const k = KEY.exec(src.slice(pos + 1, state.posMax));
  if (!k) return false;
  // Without a bibliography, a bare @word that is not a label is plain text.
  if (!isRef(k[0]) && !ctxOf(state.env)?.bib) return false;
  let end = pos + 1 + k[0].length, locator = "";
  // Pandoc's locator of a textual citation, @key [Thm. 6]: a bracket on the same line, after at
  // most one space, that is not empty, holds no bracket, ";" or "@", is no footnote ([^1]) and no
  // link ([text](url), [text][label], [label] with a definition, [text]{attrs}).
  const m = isRef(k[0]) ? null : /^ ?\[([^\[\]\n;@]*)\](?![([{])/.exec(src.slice(end, state.posMax));
  if (m && m[1].trim() && !m[1].startsWith("^") && !state.env?.references?.[state.md.utils.normalizeReference(m[1])]) {
    locator = m[1].trim();
    end += m[0].length;
  }
  if (!silent) { const t = state.push("mdplus_ref", "", 0); t.meta = { items: [{ key: k[0], suppress: false, prefix: "", locator }], bracket: false }; }
  state.pos = end;
  return true;
}

// Check every reference once labels are known; record citation order.
function collect(state: any) {
  if (state.inlineMode) return;
  const ctx = ctxOf(state.env);
  if (!ctx) return;
  for (const t of state.tokens) for (const c of t.children ?? []) {
    if (c.type !== "mdplus_ref") continue;
    const refs = c.meta.items.filter((x: Item) => isRef(x.key));
    if (refs.length && refs.length !== c.meta.items.length) diag(ctx, "error", "a group mixes cross-references and citations", c.meta.line);
    for (const it of c.meta.items as Item[]) {
      if (isRef(it.key)) {
        if (!ctx.labels.has(it.key)) diag(ctx, "error", `undefined reference @${it.key}`, c.meta.line);
      } else if (!ctx.bib) diag(ctx, "error", `citation @${it.key} but no bibliography is configured`, c.meta.line);
      else if (!ctx.bib.has(it.key)) diag(ctx, "error", `undefined citation @${it.key}`, c.meta.line);
      else if (!ctx.cited.includes(it.key)) ctx.cited.push(it.key);
    }
  }
  // Without a ::: references block, the list goes at the end, before the footnotes.
  const placed = state.tokens.some((t: any) => t.type === "container_mdplus_open" && /^\s*references\b/.test(t.info));
  if (ctx.cited.length && !placed) {
    const at = state.tokens.findIndex((t: any) => t.type === "footnote_block_open");
    const t = new state.Token("mdplus_references", "", 0);
    t.block = true;
    state.tokens.splice(at === -1 ? state.tokens.length : at, 0, t);
  }
}

// ---- cross-references ----

const fmt = (l: Label) => (l.type === "eq" ? `(${l.num})` : l.num ?? "");
const plural = (name: string) => (name.endsWith("y") ? name.slice(0, -1) + "ies" : name + "s");
// Links whose kind has tooltips on carry data-tip; the page then loads tips.js (see page.ts).
const KIND: Record<string, TipKind> = { eq: "equations", fig: "figures", tab: "tables", sec: "sections" };
const tip = (ctx: Ctx, kind: TipKind) => (ctx.settings.tooltips?.[kind] === true ? " data-tip" : "");

function consecutive(a: Label, b: Label) {
  const [pa, na] = [a.num!.replace(/\d+$/, ""), +a.num!.match(/\d+$/)![0]];
  return pa === b.num!.replace(/\d+$/, "") && +b.num!.match(/\d+$/)![0] === na + 1;
}

function renderRefs(md: MarkdownIt, ctx: Ctx, items: Item[], env: any): string {
  const link = (l: Label, text: string) => `<a class="ref" href="#${esc(l.id)}"${tip(ctx, KIND[l.type] ?? "theorems")}>${text}</a>`;
  const labels: (Label | string)[] = items.map((it) => ctx.labels.get(it.key) ?? it.key);
  if (items.every((it) => it.suppress))
    return labels.map((l) => (typeof l === "string" ? missing(l) : link(l, fmt(l) || l.name))).join(", ");
  // Group consecutive items of the same kind: "Theorems 2 and 3", "Theorem 2 and Lemma 4".
  const groups: (Label | string)[][] = [];
  for (const l of labels) {
    const g = groups[groups.length - 1];
    if (g && typeof l !== "string" && typeof g[0] !== "string" && g[0].name === l.name && l.num) g.push(l);
    else groups.push([l]);
  }
  const phrases = groups.map((g) => {
    if (typeof g[0] === "string") return missing(g[0]);
    const first = g[0] as Label;
    if (!first.num) {
      // A title that refers back to itself, directly or through another title: the kind alone.
      const drawing = (ctx.drawing ??= new Set());
      if (drawing.has(first.id)) {
        diag(ctx, "warning", `the title of @${first.id} refers back to itself; that reference shows only "${first.name}"`, first.line);
        return first.name;
      }
      drawing.add(first.id);
      // Unnumbered target: a section by its title, a block by its name and title.
      const title = first.titleToken && renderLinkText(md, first.titleToken.children, env);
      const text = first.type === "sec" && first.titleToken ? title : `${first.name}${title ? ` (${title})` : ""}`;
      drawing.delete(first.id);
      return link(first, text);
    }
    if (g.length === 1) return link(first, `${first.name} ${fmt(first)}`);
    // Compress runs of three or more consecutive numbers: "Theorems 2 to 4".
    const parts: string[] = [];
    for (let i = 0; i < g.length;) {
      let j = i;
      while (j + 1 < g.length && consecutive(g[j] as Label, g[j + 1] as Label)) j++;
      if (j - i >= 2) { parts.push(`${link(g[i] as Label, fmt(g[i] as Label))} to ${link(g[j] as Label, fmt(g[j] as Label))}`); i = j + 1; }
      else parts.push(link(g[i] as Label, fmt(g[i++] as Label)));
    }
    return `${plural(first.name)} ${andList(parts)}`;
  });
  return andList(phrases);
}
const andList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const missing = (key: string) => `<span class="ref-missing">??${esc(key)}</span>`;

// ---- citations ----

function renderCites(md: MarkdownIt, ctx: Ctx, items: Item[], bracket: boolean, env: any): string {
  const math = (tex: string) => renderMath(ctx, tex, false);
  const style = ctx.settings.citations;
  const one = (it: Item) => {
    const e = ctx.bib?.get(it.key);
    if (!e) return { e, text: missing(it.key) };
    return { e, text: "" };
  };
  const inline = (s: string) => (s ? renderInline(md, s, { mdplus: env?.mdplus }) : "");
  if (style === "numbered") {
    const nums = items.map((it) => {
      const { e, text } = one(it);
      if (!e) return text;
      const n = ctx.cited.indexOf(it.key) + 1;
      return `<a class="cite" href="#ref-${esc(it.key)}"${tip(ctx, "citations")}>${n}</a>${it.locator ? `, ${inline(it.locator)}` : ""}`;
    });
    const list = `[${nums.join(items.some((i) => i.locator) ? "; " : ", ")}]`;
    if (bracket) return (items[0].prefix ? inline(items[0].prefix) + " " : "") + list;
    const e = ctx.bib?.get(items[0].key);
    return e ? `${shortAuthors(e, math)} ${list}` : list;
  }
  const parts = items.map((it) => {
    const { e, text } = one(it);
    if (!e) return text;
    const who = it.suppress ? "" : shortAuthors(e, math);
    const body = bracket ? `${who}${who ? ", " : ""}${esc(year(e))}` : `${who} (${esc(year(e))}${it.locator ? `, <span class="cite-loc">${inline(it.locator)}</span>` : ""})`;
    const loc = bracket && it.locator ? `, ${inline(it.locator)}` : "";
    return `${it.prefix ? inline(it.prefix) + " " : ""}<a class="cite" href="#ref-${esc(it.key)}"${tip(ctx, "citations")}>${body}</a>${loc}`;
  });
  return bracket ? `(${parts.join("; ")})` : parts.join("; ");
}

export function referencesHtml(ctx: Ctx): string {
  if (!ctx.bib || !ctx.cited.length) return "";
  const math = (tex: string) => renderMath(ctx, tex, false);
  const style = ctx.settings.citations;
  let keys = [...ctx.cited];
  if (style === "author-year") {
    const sortKey = (k: string) => { const e = ctx.bib!.get(k)!; return `${e.authors.map((a) => a[1]).join(" ").toLowerCase()} ${year(e)}`; };
    keys = keys.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  }
  const items = keys.map((k, i) => `<li id="ref-${esc(k)}"${style === "numbered" ? ` data-n="${i + 1}"` : ""}>${formatEntry(ctx.bib!.get(k)!, style, math)}</li>`);
  return `<h2 class="references-title">References</h2>\n<ol class="bib bib-${style}">\n${items.join("\n")}\n</ol>\n`;
}

export function refsPlugin(md: MarkdownIt) {
  md.inline.ruler.before("link", "mdplus_ref", citeRule);
  md.core.ruler.push("mdplus_refs", collect);
  md.renderer.rules.mdplus_references = (_t, _i, _o, env) => {
    const ctx = ctxOf(env);
    return ctx ? `<section class="references">\n${referencesHtml(ctx)}</section>\n` : "";
  };
  md.renderer.rules.mdplus_ref = (tokens, idx, _o, env) => {
    const ctx = ctxOf(env), { items, bracket } = tokens[idx].meta;
    if (!ctx) return esc(tokens[idx].content);
    return isRef(items[0].key) ? renderRefs(md, ctx, items, env) : renderCites(md, ctx, items, bracket, env);
  };
}
