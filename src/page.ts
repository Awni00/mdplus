// The page shell: title block, ToC, theme toggle, and the CSS packed into one file. KaTeX's
// fonts are embedded only for the families the page's math uses.

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type MarkdownIt from "markdown-it";
import { clientScripts } from "./plugins.js";
import { plain, renderLinkText } from "./structure.js";
import { type Ctx, assetDir, diag, esc, renderInline } from "./types.js";

const ROOT_END = "<!--/mdplus-root-->";
const assets = new Map<string, string>();
const asset = (name: string) => {
  if (!assets.has(name)) assets.set(name, fs.readFileSync(path.join(assetDir(), name), "utf8"));
  return assets.get(name)!;
};
let fonts: { faces: Record<string, string[]>; classes: Record<string, string> } | null = null;

function katexCss(body: string): string {
  fonts ??= JSON.parse(asset("katex-fonts.json"));
  const families = new Set(["KaTeX_Main", "KaTeX_Math"]);
  // A substring test per font class is far cheaper than parsing every class attribute; a false
  // positive only embeds one font too many.
  for (const [c, family] of Object.entries(fonts!.classes)) if (!families.has(family) && body.includes(c)) families.add(family);
  return [...families].flatMap((f) => fonts!.faces[f] ?? []).join("\n") + "\n" + asset("katex.css");
}

const TOGGLE = `<button class="theme-toggle" type="button" aria-label="Toggle light or dark mode" title="Toggle light/dark">
<svg class="icon-sun" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>
<svg class="icon-moon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>
</button>`;

/** What serve and the VS Code panel add to a page: the folders above it, and on a folder's landing
 *  page the list of its notes, with the folder's name, a line about it and the introduction's file. */
export interface Nav {
  crumbs: { name: string; href: string }[];
  file?: string;      // a note: its path from the root, for the "go to note" box
  landing?: { name: string; dir: string /* its full path: what the reader chose is kept under it */; list: string; about: string; intro?: { name: string; href: string; about: string } };
}

// The row above the title: the breadcrumb, and at the right end the "go to note" button and the toggle.
const crumbRow = (nav: Nav, toggle: string) => !nav.crumbs.length && !nav.file ? "" :
  `<div class="crumb-row">\n<nav class="crumbs" aria-label="Folders"${nav.file ? ` data-file="${esc(nav.file)}"` : ""}>${nav.crumbs.map((c) => `<a href="${esc(c.href)}">${esc(c.name)}</a>`).join("<i>/</i>")}</nav>\n<div class="crumb-acts">${nav.file ? `<button class="goto" type="button">Go to note <kbd>/</kbd></button>` : ""}${toggle}</div>\n</div>\n`;

// A landing page's body: the introduction, which nav.js folds when it is long, and the list.
const landingHtml = ({ dir, intro, list }: NonNullable<Nav["landing"]>, body: string) =>
  `${intro ? `<section class="n-intro"><div class="n-body">\n${body}</div>\n<p class="n-foot"><button class="n-more" type="button" data-name="${esc(intro.name)}">Show all of ${esc(intro.name)}</button><a href="${esc(intro.href)}">Open ${esc(intro.name)}${intro.about}</a></p></section>\n` : ""}<div class="n-list" data-dir="${esc(dir)}">
<div class="n-bar"><input type="search" placeholder="Filter by title or folder" aria-label="Filter notes"><div class="n-sort" role="group" aria-label="Order"><button type="button" data-k="folder" aria-pressed="true">Folder</button><button type="button" data-k="recent" aria-pressed="false">Recent</button><button type="button" data-k="open" aria-pressed="false">Comments</button></div><button class="n-details" type="button" aria-pressed="false">Details</button></div>
${list}
</div>
`;

/** What a list of notes shows of one, as HTML that can go in a link and as plain text: its title,
 *  else its file's name; its description, else its subtitle; and its authors, where the HTML leaves
 *  out a last part in parentheses, "Claude (Opus 5.5)". */
export function aboutOf(ctx: Ctx, md: MarkdownIt, env: any): Record<"title" | "desc" | "by", { html: string; text: string }> {
  const s = ctx.settings, name = path.basename(ctx.file || "untitled").replace(/\.(md|markdown)$/i, "");
  const kids = (t: unknown) => md.parseInline(String(t), { mdplus: env?.mdplus })[0]?.children ?? [];
  const both = (k: any[]) => ({ html: renderLinkText(md, k, env), text: plain(k) });
  const title = both(s.title ? kids(s.title) : ctx.titleTokens ?? []), authors = [s.author ?? []].flat().map(String);
  return {
    title: { html: title.html || esc(name), text: title.text || name },
    desc: both(kids(s.description || s.subtitle || "")),
    by: { html: both(kids(authors.map((a) => a.replace(/(\S)\s+\([^()]*\)\s*$/, "$1")).join(", "))).html, text: both(kids(authors.join(", "))).text },
  };
}

/** Title, subtitle, authors and date; shared by the page and the VS Code preview. The page also gives
 *  the theme toggle, which goes in the breadcrumb's row, else in the title's, else above the text. */
export function titleBlock(ctx: Ctx, md: MarkdownIt, env: any, nav?: Nav, toggle = ""): string {
  const s = ctx.settings;
  const inline = (x: string) => renderInline(md, x, { mdplus: env?.mdplus });
  const titleHtml = s.title ? inline(s.title) : ctx.titleTokens ? md.renderer.renderInline(ctx.titleTokens, md.options, env) : esc(nav?.landing?.name ?? "");
  const row = nav ? crumbRow(nav, toggle) : "", above = row || (toggle && toggle + "\n");
  if (!titleHtml) return above && `<header class="title-block ${row ? "bare" : "empty"}">\n${above}</header>\n`;
  const authors = s.author ? (Array.isArray(s.author) ? s.author : [s.author]).map(String) : [];
  const byline = [authors.map(inline).join(", "), s.date ? esc(String(s.date)) : ""].filter(Boolean).join(" · ");
  return `<header class="title-block">\n${above}<h1 class="title">${titleHtml}</h1>\n${s.subtitle ? `<p class="subtitle">${inline(s.subtitle)}</p>\n` : ""}${byline ? `<p class="byline">${byline}</p>\n` : ""}${nav?.landing ? `<p class="byline n-about">${s.title || ctx.titleTokens ? `${esc(nav.landing.name)}/ · ` : ""}${nav.landing.about}</p>\n` : ""}</header>\n`;
}

const KEEP = `<button class="toc-keep" type="button" aria-label="Keep the contents open or fold them" title="Keep open or fold (t)"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg></button>`;

/** The ToC (empty unless toc is on); shared by the page and the VS Code preview. On the page it folds:
 *  a button, with a dash for each entry, opens the box with the list (base.css says where). */
export function tocNav(ctx: Ctx, md: MarkdownIt, env: any, folds = false): string {
  if (!ctx.settings.toc || !ctx.toc.length) return "";
  const list = `<div class="toc-label">Contents${folds ? KEEP : ""}</div>\n<ol>\n${ctx.toc.map((h) =>
    `<li class="toc-l${h.level}"><a href="#${esc(h.id)}">${h.num ? `<span class="sec-num">${h.num}</span>` : ""}${renderLinkText(md, h.token.children, env)}</a></li>`).join("\n")}\n</ol>\n`;
  const show = () => `<button class="toc-show" type="button" aria-label="Contents" aria-expanded="false" style="--n:${ctx.toc.length}"><span>Contents</span>${ctx.toc.map((h) => `<i class="toc-l${h.level}"></i>`).join("")}</button>\n`;
  return `<nav class="toc" aria-label="Contents">\n${folds ? `${show()}<div class="toc-box">\n${list}</div>\n` : list}</nav>\n`;
}

export function page(ctx: Ctx, md: MarkdownIt, body: string, env: any, { reload, nonce, nav }: { reload?: string; nonce?: string; nav?: Nav } = {}): { html: string; styleKey: string } {
  const s = ctx.settings, script = nonce ? `<script nonce="${nonce}">` : "<script>";   // a nonce where a content security policy asks for one
  // The theme picked with the toggle is kept in localStorage; the VS Code panel (the one page with a
  // nonce) sets its theme itself. Whether the contents are kept open or folded is read in both.
  const header = titleBlock(ctx, md, env, nav, TOGGLE);
  const titleText = (s.title ?? plain(ctx.titleTokens ?? [])) || (nav?.landing?.name ?? path.basename(ctx.file || "untitled", ".md"));
  if (nav?.landing) body = landingHtml(nav.landing, body);
  const toc = tocNav(ctx, md, env, true);
  const sections = s.numbering.sections ? " numbered" : "";
  const threads = body.includes('<span class="cm-thread'), marks = threads || body.includes('<mark class="cm');   // (a thread on a whole block has no <mark>)
  const layout = `layout${toc ? " with-toc" : ""}${nav?.landing ? " landing" : ""}${sections}${threads ? " has-cm" : ""}`;
  const root = `<div id="mdplus-root" class="${layout}">\n${header}${toc}<main>\n${body}</main>\n</div>`;

  const theme = s.theme.css.map((f) => {
    try { ctx.deps.add(f); return fs.readFileSync(f, "utf8"); }
    catch { diag(ctx, "error", `cannot read theme stylesheet ${f}`); return ""; }
  }).join("\n");
  const hasMath = body.includes('class="katex') || header.includes('class="katex');
  const tips = / data-tip[\s>]/.test(root);
  // Browser plugins' scripts, only on pages with their blocks; their names are part of the style key,
  // so serve and the panel load the whole page again when the set changes. So are the root's classes,
  // which a swap of its content leaves as they are (a ToC or a first comment appears).
  const clients = [...(ctx.clients ?? [])], scripts = clientScripts(clients);
  const css = `${hasMath ? katexCss(root) + "\n" : ""}${asset("base.css")}\n${tips ? asset("tips.css") + "\n" : ""}${marks ? asset("comments.css") + "\n" : ""}${nav ? asset("nav.css") + "\n" : ""}${theme}`;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="mdplus">
<title>${esc(titleText.replace(/\$/g, ""))}</title>
<style>
${css}
</style>
${nonce ? "" : `${script}try{var t=localStorage.getItem("mdplus-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}</script>\n`}${toc ? `${script}try{var c=localStorage.getItem("mdplus-toc");if(c==="open"||c==="closed")document.documentElement.dataset.toc=c}catch(e){}</script>\n` : ""}</head>
<body>
${root}
${ROOT_END}
${script}
${asset("page.js")}${tips ? asset("tips.js") : ""}${threads ? asset("comments-hover.js") : ""}${reload ? "\n" + reload : ""}${nav ? "\n" + asset("nav.js") : ""}
</script>
${scripts.map((s) => `${script}\n${s}\n</script>\n`).join("")}</body>
</html>
`;
  return { html, styleKey: createHash("sha1").update(css).update("\0" + layout).update(clients.map((p) => "\0" + p.name).join("")).digest("hex") };
}

/** The part of a page that serve swaps in place on each update. It ends at the last marker: one
 *  written in the note comes before it, and in plugins' scripts, after it, "<!--" is escaped. */
export const rootOf = (html: string) => {
  const a = html.indexOf('<div id="mdplus-root"'), b = html.lastIndexOf(`</div>\n${ROOT_END}`);
  return html.slice(html.indexOf(">", a) + 1, b);
};
