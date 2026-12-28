// Block structure on markdown-it's token stream: ::: theorem-like blocks, Obsidian callouts,
// figures, table captions, task lists, {#id} attributes, then one numbering pass that
// assigns numbers, ids and labels and collects the ToC.

import fs from "node:fs";
import type MarkdownIt from "markdown-it";
import container from "markdown-it-container";
import { type Ctx, diag, esc } from "./types.js";
import { ICONS } from "./icons.js";
import { blockSuffix, onlyThreads, sourceAsWritten, splitThreads } from "./comments.js";
import { missingHint, parseInfo as fenceInfo } from "./plugins.js";

export const NUMBERED = ["theorem", "proposition", "lemma", "corollary", "claim", "conjecture", "definition", "example", "remark", "exercise"];
const UNNUMBERED = ["proof", "intuition", "note"];
export const TYPES = ["sec", "def", "thm", "prop", "lem", "cor", "clm", "rem", "ex", "eq", "fig", "tab"];
const PREFIX_KIND: Record<string, string[]> = { thm: ["theorem"], prop: ["proposition"], lem: ["lemma"], cor: ["corollary"], clm: ["claim"], def: ["definition"], rem: ["remark"], ex: ["example", "exercise"] };
const CALLOUTS: Record<string, string> = { note: "info", tip: "lightbulb", important: "message", warning: "alert", caution: "octagon" };
const ATTR = /\s*\{#([\w:.-]+)\}\s*$/;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const ctxOf = (env: any): Ctx | undefined => env?.mdplus;

function parseInfo(info: string) {
  const m = /^\s*(\w+)(\*?)([+-]?)\s*([\s\S]*)$/.exec(info)!;
  let rest = m[4].trim(), label: string | undefined;
  const a = /\{#([\w:.-]+)\}/.exec(rest);
  if (a) { label = a[1]; rest = (rest.slice(0, a.index) + rest.slice(a.index + a[0].length)).trim(); }
  if (/^\(.*\)$/s.test(rest)) rest = rest.slice(1, -1).trim();
  return { kind: m[1].toLowerCase(), star: m[2] === "*", fold: m[3], title: rest, label };
}

// ---------- block-level transforms (after the block parse, before inline parsing) ----------

function callouts(state: any) {
  const tokens = state.tokens, ctx = ctxOf(state.env);
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== "blockquote_open" || tokens[i + 2]?.type !== "inline") continue;
    const inline = tokens[i + 2];
    const m = /^\[!([\w-]+)\]([+-]?)[ \t]*(.*)(?:\n|$)/.exec(inline.content);
    if (!m) continue;
    const type = m[1].toLowerCase(), conf = ctx?.settings.callouts[type];
    if (!CALLOUTS[type] && !conf && ctx) diag(ctx, "warning", `unknown callout type "${type}" (define it under callouts: in the config)`, (tokens[i].map?.[0] ?? 0) + 1);
    // A title that is only a comment keeps the default one, as does one of which hiding comments leaves nothing.
    const own = m[3].trim(), named = conf?.title || cap(type), hide = ctx?.settings.comments === "hide";
    const title = hide && !sourceAsWritten(own).trim() ? named : blockSuffix(own)?.threads.length ? `${named} ${own}` : own || named;
    const meta = { type, fold: m[2], title };
    inline.content = inline.content.slice(m[0].length);
    // What is left of the paragraph starts on the next line.
    const map: [number, number] | null = inline.map;
    if (map) tokens[i + 1].map = inline.map = [map[0] + 1, map[1]];
    let depth = 0, j = i;
    for (; j < tokens.length; j++) {
      if (tokens[j].type === "blockquote_open") depth++;
      if (tokens[j].type === "blockquote_close" && --depth === 0) break;
    }
    tokens[i].type = "callout_open"; tokens[i].meta = meta;
    tokens[j].type = "callout_close"; tokens[j].meta = meta;
    if (!inline.content.trim()) tokens.splice(i + 1, 3);
    // The title is an inline token like any other, on the callout's first line, so the rules that
    // follow (comments, references, citations) see it.
    const token = (type: string, nesting: 0 | 1 | -1, o: any) => Object.assign(new state.Token(type, "", nesting), { block: true, level: tokens[i].level + 1, meta }, o);
    tokens.splice(i + 1, 0, token("callout_title_open", 1, {}),
      token("inline", 0, { content: meta.title, map: map && [map[0], map[0] + 1], children: [], level: tokens[i].level + 2, meta: null }),
      token("callout_title_close", -1, {}), token("callout_body_open", 1, {}));
  }
}

// A ::: block's title is an inline token too, on the block's first line, until the numbering pass
// runs it into the block's head.
function blockTitles(state: any) {
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== "container_mdplus_open") continue;
    const { kind, title } = parseInfo(splitThreads(tokens[i].info).info), map = tokens[i].map;
    if (!title || kind === "references") continue;
    const inline = new state.Token("inline", "", 0);
    Object.assign(inline, { content: title, map: map && [map[0], map[0] + 1], children: [], block: true, level: tokens[i].level + 1, meta: { blockTitle: true } });
    tokens.splice(i + 1, 0, inline);
  }
}

// A caption line `: Caption {#tab:x}` after a table, or after a fenced block: a figure the block's
// plugin draws (plugins.ts), or its code. A fenced block is a table when its plugin says so (csv),
// or, with nothing drawing it, when its label is tab:; else a figure, captioned below.
function captions(state: any) {
  const tokens = state.tokens, ctx = ctxOf(state.env);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i], fenced = t.type === "fence";
    if ((t.type !== "table_close" && !fenced) || tokens[i + 1]?.type !== "paragraph_open") continue;
    const inline = tokens[i + 2];
    if (!/^:\s/.test(inline.content)) continue;
    let start = i;
    if (!fenced) while (tokens[start].type !== "table_open" || tokens[start].level !== tokens[i].level) start--;
    const meta: any = { kind: "tab" };
    // Threads at the end of the caption line are on the whole table (comments.ts), the label before them.
    const { info, threads } = splitThreads(inline.content);
    if (threads.length) Object.assign(meta, { threads, threadLine: tokens[i + 1].map?.[1] - 1 });
    inline.content = info.replace(/^:\s+/, "").replace(ATTR, (_: string, id: string) => { meta.label = id; return ""; });
    meta.caption = inline.content.trim(); meta.capMap = tokens[i + 1].map;
    if (fenced) {
      const { lang, classes } = fenceInfo(t.info), drawn = t.meta?.draw?.plugin;
      meta.kind = drawn ? drawn.kind : meta.label?.startsWith("tab:") ? "tab" : "fig";
      meta.listing = !drawn;
      const prefix = meta.label?.split(":")[0];
      if (drawn && (prefix === "fig" || prefix === "tab") && prefix !== meta.kind)
        diag(ctx!, "warning", `label {#${meta.label}} is on a ${meta.kind === "tab" ? "table" : "figure"}; its prefix suggests a ${prefix === "tab" ? "table" : "figure"}`, (t.map?.[0] ?? 0) + 1);
      const hint = ctx && !t.meta?.draw && !classes.includes("code") ? missingHint(lang) : null;
      if (hint) diag(ctx!, "warning", hint, (t.map?.[0] ?? 0) + 1);
    }
    const [po, , pc] = tokens.splice(i + 1, 3);
    po.type = "figcap_open"; pc.type = "figcap_close"; po.meta = pc.meta = meta;
    const open = new state.Token("capfig_open", "figure", 1), close = new state.Token("capfig_close", "figure", -1);
    open.meta = close.meta = meta; open.map = tokens[start].map;
    if (meta.kind === "fig") {
      // A figure's caption goes below it.
      tokens.splice(i + 1, 0, po, inline, pc, close);
      tokens.splice(i, 0, open);
    } else {
      tokens.splice(i + 1, 0, close);
      tokens.splice(start, 0, open, po, inline, pc);
    }
    i += 5;
  }
}

// ---------- inline-level transforms ----------

function stripAttr(inline: any): string | undefined {
  const last = inline.children?.[inline.children.length - 1];
  if (last?.type !== "text") return;
  const m = ATTR.exec(last.content);
  if (!m) return;
  last.content = last.content.slice(0, m.index);
  inline.content = inline.content.replace(ATTR, "");
  return m[1];
}

function figuresAndTasks(state: any) {
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === "paragraph_open" && tokens[i + 1].type === "inline") {
      // A figure: an image with a caption alone in its paragraph, then at most a {#label} and threads
      // on the whole figure (comments.ts gives them an anchor).
      const inline = tokens[i + 1], kids: any[] = inline.children;
      const blank = (c: any) => (c.type === "text" && !c.content.trim()) || c.type === "softbreak";
      let k = kids.findIndex((c) => !blank(c));
      const img = kids[k];
      while (++k < kids.length && blank(kids[k]));
      const attr = kids[k]?.type === "text" ? ATTR.exec(kids[k].content) : null;
      if (attr?.index === 0) k++;
      const rest = kids.slice(k);
      if (img?.type === "image" && img.children?.length && (rest.every(blank) || onlyThreads(rest))) {
        const meta: any = { kind: "fig", label: attr?.index === 0 ? attr[1] : undefined, img };
        if (!rest.every(blank)) meta.threadKids = rest;
        inline.children = [img];
        t.type = "figure_open"; t.tag = "figure"; t.meta = meta;
        tokens[i + 2].type = "figure_close"; tokens[i + 2].tag = "figure"; tokens[i + 2].meta = meta;
      }
    }
    if (t.type === "list_item_open" && tokens[i + 1].type === "paragraph_open" && tokens[i + 2]?.type === "inline") {
      const first = tokens[i + 2].children?.[0];
      const m = first?.type === "text" && /^\[([ xX])\]\s/.exec(first.content);
      if (m) {
        first.content = first.content.slice(m[0].length);
        const box = new state.Token("html_inline", "", 0);
        box.content = `<input type="checkbox" disabled${m[1] === " " ? "" : " checked"}> `;
        tokens[i + 2].children.unshift(box);
        t.attrJoin("class", "task");
      }
    }
  }
}

// ---------- numbering ----------

/** Inline tokens as the text was written: without comments and their marks, and with a suggestion's
 *  old text (what `comments: hide` shows). A new list; the tokens themselves are shared. */
function asWritten(kids: any[]): any[] {
  let skip = 0;
  return kids.filter((c) => {
    if (/^mdplus_cm_(thread|ins)_open$/.test(c.type)) skip++;
    else if (/^mdplus_cm_(thread|ins)_close$/.test(c.type)) skip--;
    else return !skip && !c.type.startsWith("mdplus_cm_");
    return false;
  });
}

/** The text of inline tokens as written: for a heading's id, which then does not change with a
 *  comment, and for the page's <title>. */
export function plain(kids: any[]): string {
  return asWritten(kids).map((c) => (c.type === "text" || c.type === "code_inline" || c.type.startsWith("mdplus_math") ? c.content : c.children ? plain(c.children) : "")).join("");
}

/** A heading or title repeated as the text of a link (a contents entry, a reference to an unnumbered
 *  section or block): as written, and without links of its own, as HTML allows none inside a link.
 *  Their text stays; a footnote's mark goes, and so does a space left at the end by a comment. */
export function renderLinkText(md: MarkdownIt, kids: any[], env: any): string {
  // Links go before rendering, which in an included file rewrites a link's path, once; the anchors
  // left are those of references, citations and raw HTML.
  const out = asWritten(kids).filter((c) => !/^(link_open|link_close|footnote_ref)$/.test(c.type));
  return md.renderer.renderInline(out, md.options, env).replace(/<\/?a(?=[\s>])(?:"[^"]*"|'[^']*'|[^"'>])*>/gi, "").trim();
}
const slug = (s: string) => s.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-") || "section";

function numbering(state: any) {
  if (state.inlineMode) return;
  const ctx = ctxOf(state.env);
  if (!ctx) return;
  const tokens = state.tokens, { sections, theorems } = ctx.settings.numbering;
  const line = (t: any) => (t?.map ? t.map[0] + 1 : undefined);

  // Title: a # heading that opens the document, unless the front matter gives one.
  const first = tokens.findIndex((t: any) => t.type !== "front_matter" && !(t.type === "html_block" && /^<!--/.test(t.content)));
  let titleIdx = -1;
  if (tokens[first]?.type === "heading_open" && tokens[first].tag === "h1" && !ctx.settings.title) {
    ctx.titleTokens = tokens[first + 1].children;
    if (ctx.fragment) titleIdx = first; // VS Code: keep it as a heading, but unnumbered
    else tokens.splice(first, 3);
  }
  const levels = tokens.filter((t: any, i: number) => t.type === "heading_open" && i !== titleIdx).map((t: any) => +t.tag.slice(1));
  const top = levels.length ? Math.min(...levels) : 1;

  const counts = [0, 0, 0], counters = new Map<string, number>(), ids = new Set<string>();
  const next = (key: string) => {
    counters.set(key, (counters.get(key) ?? 0) + 1);
    return sections && counts[0] ? `${counts[0]}.${counters.get(key)}` : `${counters.get(key)}`;
  };
  const register = (id: string | undefined, name: string, num: string | null, t: any, extra: any = {}) => {
    if (!id) return;
    if (ids.has(id)) diag(ctx, "error", `duplicate label {#${id}}`, line(t));
    ids.add(id);
    const type = id.includes(":") ? id.slice(0, id.indexOf(":")) : "";
    if (type && TYPES.includes(type)) ctx.labels.set(id, { id, type, name, num, line: line(t), ...extra });
  };

  let near = 0;   // the line of the last token with one: a table cell's inline token has none
  const place = (t: any) => {
    for (const c of t.children ?? []) {   // (a block's title, run into its first paragraph, has its lines already)
      if (t.map && c.meta?.pos !== undefined) c.meta.line ??= t.map[0] + 1 + (t.content.slice(0, c.meta.pos).match(/\n/g)?.length ?? 0);
      if (c.type === "image" || c.type === "mdplus_ref" || c.type === "link_open") (c.meta ??= {}).line ??= near + 1;
    }
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.map) near = t.map[0];
    if (t.type === "inline") place(t);
    if (t.type === "heading_open" && i !== titleIdx) {
      const inline = tokens[i + 1], lvl = +t.tag.slice(1) - top;
      let id = stripAttr(inline);
      let num: string | null = null;
      if (lvl <= 2) {
        counts[lvl]++;
        for (let l = lvl + 1; l < 3; l++) counts[l] = 0;
        if (lvl === 0 && sections) counters.clear();   // Theorem 2.1 starts over; without section numbers, 1, 2, 3 … runs on
        if (sections) num = counts.slice(0, lvl + 1).join(".");
      }
      if (!id) { id = slug(plain(inline.children ?? [])); for (let k = 2; ids.has(id); k++) id = `${slug(plain(inline.children ?? []))}-${k}`; }
      t.attrSet("id", id);
      t.meta = { num, id };
      register(id, "Section", num, t, { titleToken: inline });
      if (lvl <= 1) ctx.toc.push({ level: lvl, id, num, token: inline });
    } else if (t.type === "container_mdplus_open") {
      const info = parseInfo(t.info);
      if (info.kind === "references") { t.meta = info; continue; }
      const numbered = NUMBERED.includes(info.kind) && !info.star;
      const num = numbered ? next(theorems === "separate" ? info.kind : "thm") : null;
      // Proofs fold with + (starts open) or - (starts closed); unmarked ones follow proofs.fold.
      let fold = "";
      const byDefault = ctx.settings.proofs?.fold;
      if (info.kind === "proof") fold = info.fold === "+" ? "open" : info.fold === "-" ? "closed" : byDefault === "open" || byDefault === "closed" ? byDefault : "";
      else if (info.fold) diag(ctx, "warning", `only proofs fold; "${info.fold}" after ${info.kind} is ignored`, line(t));
      t.meta = { ...info, num, fold };
      if (info.label) {
        t.attrSet("id", info.label);
        const prefix = info.label.split(":")[0];
        if (PREFIX_KIND[prefix] && !PREFIX_KIND[prefix].includes(info.kind))
          diag(ctx, "warning", `label {#${info.label}} is on a ${info.kind}; its prefix suggests ${PREFIX_KIND[prefix].join(" or ")}`, line(t));
      }
      const title = tokens[i + 1]?.meta?.blockTitle ? tokens.splice(i + 1, 1)[0] : null;
      if (title) place(title);
      t.meta.titled = !!title?.children.length;   // not when hiding comments leaves nothing of it
      register(info.label, cap(info.kind), num, t, { titleToken: title });
      // Run-in head: inserted at the start of the first paragraph, or as its own paragraph. A proof
      // whose first paragraph starts with "Sketch:" keeps that paragraph as its lead line, the sketch
      // muted. A folding proof's head (and sketch) is the <summary>.
      if (info.kind === "proof") glueTombstone(state, tokens, i);
      const open = new state.Token("mdplus_head_open", "", 1), close = new state.Token("mdplus_head_close", "", -1);
      open.meta = close.meta = t.meta;
      const head = [open, ...(title?.children ?? []), close];
      const first = tokens[i + 1]?.type === "paragraph_open" ? tokens[i + 2] : null;
      const sketch = info.kind === "proof" && first?.children?.[0]?.type === "text" ? /^Sketch:[ \t]*/.exec(first.children[0].content) : null;
      if (sketch) {
        first.children[0].content = first.children[0].content.slice(sketch[0].length);
        const so = new state.Token("html_inline", "", 0), sc = new state.Token("html_inline", "", 0);
        so.content = '<span class="proof-sketch">'; sc.content = "</span>";
        first.children = [...head, so, ...first.children, sc];
        if (fold) tokens[i + 1].tag = tokens[i + 3].tag = "summary";
      } else if (first && !fold) first.children.unshift(...head);
      else {
        const p = new state.Token("inline", "", 0); p.children = head; p.content = "";
        const po = new state.Token("paragraph_open", fold ? "summary" : "p", 1), pc = new state.Token("paragraph_close", fold ? "summary" : "p", -1);
        tokens.splice(i + 1, 0, po, p, pc);
      }
    } else if (t.type === "mdplus_math_block" && t.meta?.label) {
      t.meta.num = next("eq");
      register(t.meta.label, "Equation", t.meta.num, t);
    } else if (t.type === "figure_open" || t.type === "capfig_open") {
      const fig = t.type === "figure_open" || t.meta.kind === "fig";
      t.meta.num = next(fig ? "fig" : "tab");
      if (t.meta.label) t.attrSet("id", t.meta.label);
      register(t.meta.label, fig ? "Figure" : "Table", t.meta.num, t);
    }
  }
}

// A proof ending in a paragraph: wrap its last word (or inline formula) in <span class="qed-end">, which
// CSS keeps on one line with room for the tombstone, so the tombstone never sits alone on a line.
function glueTombstone(state: any, tokens: any[], i: number) {
  let j = i + 1;
  for (let depth = 1; j < tokens.length; j++) {
    if (tokens[j].type === "container_mdplus_open") depth++;
    else if (tokens[j].type === "container_mdplus_close" && --depth === 0) break;
  }
  if (tokens[j - 1]?.type !== "paragraph_close" || tokens[j - 1].level !== tokens[i].level + 1) return;
  const kids = tokens[j - 2].children ?? [], last = kids[kids.length - 1];
  let glued: any[];
  if (last?.type === "mdplus_math_inline") glued = [kids.pop()!];
  // A formula with its punctuation (see math.ts): the whole span.
  else if (last?.type === "mdplus_nb_close") glued = kids.splice(kids.findLastIndex((k: any) => k.type === "mdplus_nb_open"));
  else if (last?.type === "text" && /\S$/.test(last.content)) {
    const k = last.content.search(/\S+$/), word = new state.Token("text", "", 0);
    word.content = last.content.slice(k); last.content = last.content.slice(0, k);
    if (!last.content) kids.pop();
    glued = [word];
  } else return;
  const o = new state.Token("html_inline", "", 0), c = new state.Token("html_inline", "", 0);
  o.content = '<span class="qed-end">'; c.content = "</span>";
  kids.push(o, ...glued, c);
}

// ---------- rendering ----------

function iconSvg(name: string | undefined, ctx: Ctx | undefined): string {
  if (name && /[/.]/.test(name)) {
    try { ctx?.deps.add(name); return fs.readFileSync(name, "utf8"); }
    catch { if (ctx) diag(ctx, "warning", `cannot read callout icon ${name}`); }
  }
  const body = ICONS[name ?? ""] ?? ICONS.info;
  return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/** Whether a ::: line's parameters open one of our blocks (also used by the include scan). */
export function isContainer(params: string): boolean {
  const kind = /^\s*(\w+)\*?[+-]?(\s|$)/.exec(params)?.[1]?.toLowerCase() ?? "";
  return NUMBERED.includes(kind) || UNNUMBERED.includes(kind) || kind === "references";
}

export function structurePlugin(md: MarkdownIt) {
  md.use(container, "mdplus", { validate: isContainer });
  md.core.ruler.after("block", "mdplus_callouts", callouts);
  md.core.ruler.after("mdplus_callouts", "mdplus_captions", captions);
  md.core.ruler.after("mdplus_captions", "mdplus_block_titles", blockTitles);
  md.core.ruler.push("mdplus_figures", figuresAndTasks);
  md.core.ruler.push("mdplus_numbering", numbering);

  const r = md.renderer.rules;
  const heading = r.heading_open ?? ((tokens: any, idx: number, o: any, _e: any, self: any) => self.renderToken(tokens, idx, o));
  r.heading_open = (tokens, idx, o, env, self) => {
    const { num, id } = tokens[idx].meta ?? {};
    const out = heading(tokens, idx, o, env, self);
    // VS Code may replace heading ids with its own slugs; keep ours reachable with an anchor.
    const anchor = id && !out.includes(`id="${esc(id)}"`) ? `<span id="${esc(id)}"></span>` : "";
    return out + anchor + (num ? `<span class="sec-num">${num}</span>` : "");
  };
  r.container_mdplus_open = (tokens, idx, _o, env) => {
    const m = tokens[idx].meta;
    if (m.kind === "references") return `<section class="references">${env?.mdplus?.referencesHtml?.() ?? ""}`;
    // id, then the source lines (serve, VS Code panel); cm-on: the block has comment threads (comments.ts).
    const t = tokens[idx], id = t.attrGet("id"), lines = t.attrGet("data-lb"), on = t.attrGet("class") === "cm-on" ? " cm-on" : "";
    const attrs = `${id ? ` id="${esc(id)}"` : ""}${lines ? ` data-lb="${esc(lines)}"` : ""}${t.attrGet("data-t") ? ` data-t="${t.attrGet("data-t")}"` : ""}${t.attrGet("data-a") ? ` data-a="${t.attrGet("data-a")}"` : ""}`;
    if (m.fold) return `<details class="env env-proof${on}"${m.fold === "open" ? " open" : ""}${attrs}>\n`;
    return `<div class="env env-${m.kind}${on}"${attrs}>\n`;
  };
  r.container_mdplus_close = (tokens, idx) => {
    let depth = 0;
    for (let j = idx - 1; j >= 0; j--) {
      if (tokens[j].type === "container_mdplus_close") depth++;
      if (tokens[j].type === "container_mdplus_open" && depth-- === 0)
        return tokens[j].meta?.kind === "references" ? "</section>\n" : tokens[j].meta?.fold ? "</details>\n" : "</div>\n";
    }
    return "</div>\n";
  };
  r.mdplus_head_open = (tokens, idx) => {
    const m = tokens[idx].meta;
    if (m.kind === "proof") return `${m.fold ? `<span class="proof-chev" aria-hidden="true"></span>` : ""}<span class="env-head">Proof${m.titled ? " (" : ""}`;
    return `<span class="env-head">${cap(m.kind)}${m.num ? ` ${m.num}` : ""}${m.titled ? ` <span class="env-title">(` : ""}`;
  };
  r.mdplus_head_close = (tokens, idx) => {
    const m = tokens[idx].meta;
    return `${m.titled ? (m.kind === "proof" ? ")" : ")</span>") : ""}.</span> `;
  };
  r.callout_open = (tokens, idx, _o, env) => {
    const m = tokens[idx].meta, ctx = ctxOf(env), conf = ctx?.settings.callouts[m.type];
    const style = conf?.color ? ` style="--callout: ${esc(conf.color)}"` : "";
    const cls = `callout callout-${esc(m.type)}`;
    return m.fold ? `<details class="${cls}"${style}${m.fold === "+" ? " open" : ""}>` : `<div class="${cls}"${style}>`;
  };
  r.callout_title_open = (tokens, idx, _o, env) => {
    const m = tokens[idx].meta, ctx = ctxOf(env);
    return `<${m.fold ? "summary" : "div"} class="callout-title">${iconSvg(ctx?.settings.callouts[m.type]?.icon ?? CALLOUTS[m.type], ctx)}<span>`;
  };
  r.callout_title_close = (tokens, idx) => `</span></${tokens[idx].meta.fold ? "summary" : "div"}>`;
  r.callout_body_open = () => `<div class="callout-body">\n`;
  r.callout_close = (tokens, idx) => (tokens[idx].meta.fold ? "</div></details>\n" : "</div></div>\n");
  // cm-on: the figure or table has threads on it as a whole; data-lb: the source lines to add one to
  // (serve, VS Code panel), the image line or the caption line (comments.ts).
  const figAttrs = (t: any) => {
    const id = t.attrGet("id"), lines = t.attrGet("data-lb");
    return `${t.attrGet("class") === "cm-on" ? " cm-on" : ""}"${id ? ` id="${esc(id)}"` : ""}${lines ? ` data-lb="${esc(lines)}"` : ""}${t.attrGet("data-t") ? ` data-t="${t.attrGet("data-t")}"` : ""}${t.attrGet("data-a") ? ` data-a="${t.attrGet("data-a")}"` : ""}`;
  };
  r.figure_open = (tokens, idx) => `<figure class="figure${figAttrs(tokens[idx])}>`;
  r.figure_close = (tokens, idx, o, env) => {
    const m = tokens[idx].meta;
    return `<figcaption><span class="fig-label">Figure ${m.num}.</span> ${md.renderer.renderInline(m.img.children, o, env)}</figcaption></figure>\n`;
  };
  r.capfig_open = (tokens, idx) => {
    const m = tokens[idx].meta;
    return `<figure class="${m.kind === "tab" ? "table" : "figure"}${m.listing ? " listing" : ""}${figAttrs(tokens[idx])}>\n`;
  };
  r.capfig_close = () => "</figure>\n";
  r.figcap_open = (tokens, idx) => `<figcaption><span class="fig-label">${tokens[idx].meta.kind === "tab" ? "Table" : "Figure"} ${tokens[idx].meta.num}.</span> `;
  r.figcap_close = () => "</figcaption>\n";
}
