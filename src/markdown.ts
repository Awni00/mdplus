// The markdown-it setup: GitHub Markdown plus the mdplus plugins. `mdplusPlugin` is also what
// the VS Code extension adds to the built-in preview.

import fs from "node:fs";
import path from "node:path";
import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";
import { commentsPlugin } from "./comments.js";
import { highlight } from "./highlight.js";
import { mathPlugin } from "./math.js";
import { pluginsPlugin } from "./plugins.js";
import { refsPlugin } from "./refs.js";
import { titleBlock, tocNav } from "./page.js";
import { structurePlugin } from "./structure.js";
import { type Ctx, diag } from "./types.js";

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp", avif: "image/avif" };

function frontMatter(state: any, startLine: number, _end: number, silent: boolean): boolean {
  if (startLine !== 0 || state.src.slice(0, 3) !== "---" || state.tShift[0] !== 0) return false;
  let line = 1;
  for (; line < state.lineMax; line++) {
    const text = state.src.slice(state.bMarks[line], state.eMarks[line]).trimEnd();
    if (text === "---" || text === "...") break;
  }
  if (line >= state.lineMax) return false;
  // Front matter is settings and is never shown, so it leaves no token: other plugins (VS Code's
  // front-matter table, MyST's YAML code block) then have nothing to display.
  state.line = line + 1;
  return true;
}

export function mdplusPlugin(md: MarkdownIt, opts: { resolve?: (env: any, src: string) => void } = {}) {
  md.block.ruler.before("table", "mdplus_front_matter", frontMatter);
  // Keep the front-matter rule first even when other extensions add block rules after us.
  md.core.ruler.before("block", "mdplus_ctx", (state: any) => {
    const rules = (md.block.ruler as any).__rules__;
    const i = rules.findIndex((r: any) => r.name === "mdplus_front_matter");
    if (i > 0) { rules.unshift(...rules.splice(i, 1)); (md.block.ruler as any).__cache__ = null; }
    opts.resolve?.(state.env, state.src);
  });
  md.use(mathPlugin).use(structurePlugin).use(pluginsPlugin).use(refsPlugin).use(footnote).use(commentsPlugin);

  // VS Code caches parsed tokens and renders them later with a fresh env, so the render
  // context also travels with the token array and is restored before rendering.
  md.core.ruler.push("mdplus_keep_ctx", (state: any) => {
    const ctx: Ctx | undefined = state.env?.mdplus;
    if (state.inlineMode || !ctx) return;
    state.tokens.mdplus = ctx;
    if (!ctx.fragment) return;
    // In the VS Code preview, a front-matter title becomes the title block, and with a ToC the
    // body gets the page's layout: title, ToC, text, as a grid with a sticky ToC sidebar.
    const T = (type: string, nesting: number) => new state.Token(type, "", nesting);
    const toc = ctx.settings.toc && ctx.toc.length;
    state.tokens.unshift(...(toc ? [T("mdplus_layout_open", 1)] : []),
      ...(ctx.settings.title ? [T("mdplus_title", 0)] : []), ...(toc ? [T("mdplus_toc", 1)] : []));
    if (toc) state.tokens.push(T("mdplus_layout_close", -1));
  });
  md.renderer.rules.mdplus_title = (_t, _i, _o, env) => (env?.mdplus ? titleBlock(env.mdplus, md, env) : "");
  md.renderer.rules.mdplus_layout_open = () => `<div class="mdplus-layout">\n`;
  md.renderer.rules.mdplus_toc = (_t, _i, _o, env) => `${env?.mdplus ? tocNav(env.mdplus, md, env) : ""}<div class="mdplus-main">\n`;
  md.renderer.rules.mdplus_layout_close = () => "</div>\n</div>\n";
  const renderTokens = md.renderer.render.bind(md.renderer);
  md.renderer.render = (tokens: any, o: any, env: any) => {
    if (tokens.mdplus && env && !env.mdplus) env.mdplus = tokens.mdplus;
    return renderTokens(tokens, o, env);
  };

  // In an included file, relative paths start from that file's folder; links and linked images are
  // rewritten to start from the note's. Once: a token is drawn again in a comment's second card, or
  // in a reference that shows a block's title.
  const relFrom = (dir: string, abs: string) => path.relative(dir, abs).split(path.sep).map(encodeURIComponent).join("/") || ".";
  const dirOf = (ctx: Ctx, t: any) => (ctx.dirAt && t.meta?.line ? ctx.dirAt(t.meta.line - 1) : ctx.dir);
  const image = md.renderer.rules.image!;
  md.renderer.rules.image = (tokens, idx, o, env, self) => {
    const t = tokens[idx], ctx: Ctx | undefined = env?.mdplus, src = t.attrGet("src");
    if (ctx && src && !t.meta?.rewritten && !/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(src)) {
      const dir = dirOf(ctx, t), abs = path.resolve(dir, decodeURIComponent(src.split(/[?#]/)[0]));
      if (!fs.existsSync(abs)) diag(ctx, "error", `image not found: ${src}`, t.meta?.line);
      else {
        ctx.deps.add(abs);
        const mime = MIME[path.extname(abs).slice(1).toLowerCase()];
        if (ctx.images === "inline" && mime) t.attrSet("src", `data:${mime};base64,${fs.readFileSync(abs).toString("base64")}`);
        else if (ctx.images === "serve" && ctx.serveFile) t.attrSet("src", ctx.serveFile(abs));
        else if (dir !== ctx.dir) t.attrSet("src", relFrom(ctx.dir, abs) + src.slice(src.search(/[?#]|$/)));
        if (t.attrGet("src") !== src) (t.meta ??= {}).rewritten = true;
      }
    }
    return image(tokens, idx, o, env, self);
  };
  // A relative link in an included file is rewritten to start from the note's folder.
  const link = md.renderer.rules.link_open ?? ((tokens: any, idx: number, o: any, _e: any, self: any) => self.renderToken(tokens, idx, o));
  md.renderer.rules.link_open = (tokens, idx, o, env, self) => {
    const t = tokens[idx], ctx: Ctx | undefined = env?.mdplus, href = t.attrGet("href");
    if (ctx?.dirAt && href && !t.meta?.rewritten && !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(href)) {
      const dir = dirOf(ctx, t), cut = href.search(/[?#]|$/);
      if (dir !== ctx.dir) {
        let p = href.slice(0, cut);
        try { p = decodeURIComponent(p); } catch { /* as written */ }
        t.attrSet("href", relFrom(ctx.dir, path.resolve(dir, p)) + href.slice(cut));
        (t.meta ??= {}).rewritten = true;
      }
    }
    return link(tokens, idx, o, env, self);
  };
}

// Typographic replacements, narrower than markdown-it's (close to Pandoc's `smart`): `---` and
// `--` become dashes (markdown-it's guards: not `--flag` after a space) and `...` an ellipsis.
// markdown-it's own rule also makes (c) ©, (r) ®, (tm) ™, +- ±, `1..n` `1…n`, and shortens `,,`
// and runs of ? and !, which breaks inline lists like "(a), (b), (c)".
function dashesAndEllipses(state: any) {
  for (const block of state.tokens) {
    if (block.type !== "inline") continue;
    let autolink = 0;
    for (const t of block.children ?? []) {
      if (t.type === "link_open" && t.info === "auto") autolink++;
      else if (t.type === "link_close" && t.info === "auto") autolink--;
      else if (t.type === "text" && !autolink && /--|\.\.\./.test(t.content))
        t.content = t.content
          .replace(/\.\.\./g, "…")
          .replace(/(^|[^-])---(?=[^-]|$)/gm, "$1—")
          .replace(/(^|\s)--(?=\s|$)/gm, "$1–")
          .replace(/(^|[^-\s])--(?=[^-\s]|$)/gm, "$1–");
    }
  }
}

let instance: MarkdownIt | null = null;
export function markdown(): MarkdownIt {
  if (!instance) {
    instance = new MarkdownIt({ html: true, linkify: true, typographer: true, highlight });
    // Here, not in mdplusPlugin: VS Code's built-in preview keeps its own settings.
    instance.core.ruler.at("replacements", dashesAndEllipses);
    instance.use(mdplusPlugin);
  }
  return instance;
}
