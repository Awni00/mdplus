// Shared types and small helpers.
import type MarkdownIt from "markdown-it";

export type Level = "error" | "warning";
export interface Diag { level: Level; message: string; line?: number; file?: string }

export interface Settings {
  title?: string;
  subtitle?: string;
  description?: string;   // for lists of notes; not on the note's own page
  author?: string | string[];
  date?: string;
  macros: { sty: string[]; define: Record<string, string> };
  bibliography: string[];
  citations: "author-year" | "numbered";
  theme: { css: string[] };
  callouts: Record<string, { color?: string; icon?: string; title?: string }>;
  numbering: { sections: boolean; theorems: "shared" | "separate" };
  toc: boolean;
  tooltips: Record<TipKind, boolean>;
  comments: "show" | "hide";
  proofs: { fold: "none" | "open" | "closed" };
  plugins: Record<string, boolean>;   // installed plugins are on; false switches one off
  landing: { intro: string[]; include: string[]; exclude: string[] };   // a folder's page: its introduction, and the notes in its list
  frontmatter: { allow: string[] };   // a project's own front-matter keys: no "unknown setting" warning (config only)
  math: { width: string | false };    // the column's width (the page's --width), for check's warning on wide displays
}

export type TipKind = "citations" | "theorems" | "equations" | "figures" | "tables" | "sections";

export interface Label { id: string; type: string; name: string; num: string | null; titleToken?: any; line?: number }
export interface TocEntry { level: number; id: string; num: string | null; token: any }

/** One comment thread in the source: its line, the highlighted source text ("" at a point; a
 *  suggestion's old text, else its new text), the thread's source up to the end of that line (to
 *  find it again), and the comments. A thread on a suggested edit has its kind and source texts. */
export interface Thread {
  line: number; anchor: string; head: string; comments: { by: string; text: string }[];
  sg?: { kind: "ins" | "del" | "sub"; old: string; new: string };
}

/** last is what a citation shows. Only names in biblatex's extended format have the third part: the
 *  suffix goes after last and the prefix after the initials, in the list of references. */
export type BibName = [first: string, last: string, more?: { prefix?: string; suffix?: string; initials?: string }];
export interface BibEntry { key: string; type: string; fields: Record<string, string>; authors: BibName[] }

// Everything a render needs, carried in markdown-it's env as env.mdplus.
export interface Ctx {
  file: string;                       // absolute path of the note ("" for stdin)
  dir: string;                        // folder used to resolve images
  dirAt?: (line: number) => string;   // with includes: the folder of the file a (0-based) line is from
  settings: Settings;
  macros: Record<string, any>;
  bib: Map<string, BibEntry> | null;
  diags: Diag[];
  deps: Set<string>;                  // files the page depends on (for serve)
  images: "inline" | "link" | "serve" | "check";
  sourceMap?: boolean;                // serve: source lines on text blocks, and comments' sources
  fragment: boolean;                  // VS Code preview: no page shell, keep the # title
  // filled during the render
  labels: Map<string, Label>;
  drawing?: Set<string>;              // unnumbered labels whose titles are being drawn as references (refs.ts)
  cited: string[];
  toc: TocEntry[];
  titleTokens: any[] | null;
  threads: Thread[];
  serveFile?: (abs: string) => string;
  referencesHtml?: () => string;
  refsPlaced?: boolean;
  measure?: boolean;                  // check: warn about displays wider than the column (mathwidth.ts)
  mathKey?: string;                   // math cache key (unset when the note defines macros)
  pending?: boolean;                  // a block's plugin was not loaded yet (render() said so)
  clients?: Set<any>;                 // browser plugins whose blocks are on the page (plugins.ts)
}

/** md.renderInline without going through md.renderer.render, which other plugins may wrap: VS Code's
 *  built-in Mermaid plugin prefixes every render() with a config <span> and a newline, which showed
 *  as a space after "(" in theorem titles and citations. */
export function renderInline(md: MarkdownIt, src: string, env: any): string {
  const children = md.parseInline(src, env)[0]?.children ?? [];
  return md.renderer.renderInline(children, md.options, env);
}

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function diag(ctx: Ctx, level: Level, message: string, line?: number) {
  if (!ctx.diags.some((d) => d.message === message && d.line === line)) ctx.diags.push({ level, message, line });
}

export const assetDir = (): string => (globalThis as any).__mdplusDir;
