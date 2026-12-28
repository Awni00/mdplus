// check: a warning for display math wider than the reading column, without a browser.
//
// KaTeX lays a formula out as nested boxes whose sizes are in the HTML it writes (kerns, struts,
// table columns) or in its font metrics (each glyph's advance). widthOf() walks that tree and adds
// the boxes up the way the stylesheet places them: side by side in a row, the widest in a stack
// (fractions, limits, the rows of a table column). An aligned or cases block is a table, so its
// width is that of its widest line. The result is in ems of the formula's font.
//
// Against a browser, on formulas 4 to 47em wide, the estimate is within 1%; what it cannot know
// (a theme's fonts, glyphs KaTeX has no metrics for) is covered by the tolerance below.

import katex from "katex";
import metricsData from "katex/src/fontMetricsData.js";
import { lengthPx } from "./config.js";
import { type Ctx, diag } from "./types.js";

// The table KaTeX builds its own boxes from: font, then character code, then [depth, height, italic, skew, width].
const metrics = metricsData as unknown as Record<string, Record<number, number[]>>;
const FONT: Record<string, string> = {
  mathnormal: "Math-Italic", mathit: "Main-Italic", textit: "Main-Italic", mathbf: "Main-Bold", textbf: "Main-Bold",
  boldsymbol: "Math-BoldItalic", mathbb: "AMS-Regular", textbb: "AMS-Regular", amsrm: "AMS-Regular", mathcal: "Caligraphic-Regular",
  mathfrak: "Fraktur-Regular", textfrak: "Fraktur-Regular", mathscr: "Script-Regular", textscr: "Script-Regular",
  mathsf: "SansSerif-Regular", textsf: "SansSerif-Regular", mathboldsf: "SansSerif-Bold", textboldsf: "SansSerif-Bold",
  mathitsf: "SansSerif-Italic", mathsfit: "SansSerif-Italic", textitsf: "SansSerif-Italic", mathtt: "Typewriter-Regular", texttt: "Typewriter-Regular",
};
const SIZES = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.44, 1.728, 2.074, 2.488];   // KaTeX's size1 … size11
const em = (v: unknown) => (typeof v === "string" && v.endsWith("em") ? parseFloat(v) || 0 : 0);

// A symbol knows the advance of one glyph; KaTeX joins the letters of \text{…} and \mathrm{…} into
// one symbol, whose letters are looked up here.
function symbol(n: any): number {
  const chars = [...(n.text as string)];
  // KaTeX's table gives the double and triple integrals the width of the single one.
  const more = n.text === "\u222c" ? 1 : n.text === "\u222d" ? 2 : 0;
  if (chars.length < 2) return (n.width || 0) + (n.italic || 0) + more * (n.classes.includes("large-op") ? 0.53 : 0.36);
  const font = metrics[(n.classes as string[]).map((c) => FONT[c]).find(Boolean) ?? "Main-Regular"];
  let w = n.italic || 0;
  for (const ch of chars) {
    const code = ch.codePointAt(0)!, m = font[code] ?? metrics["Main-Regular"][code];
    w += m ? m[4] : code >= 0x2e80 ? 1 : 0.5;
  }
  return w;
}

/** Width of a node of KaTeX's HTML tree, in ems of its parent's font. */
function widthOf(n: any): number {
  const cls: string[] = n.classes ?? [], st = n.style ?? {};
  const has = (c: string) => cls.includes(c);
  // Boxes that take no room in their line.
  if (has("strut") || has("pstrut") || has("vlist-s") || has("rlap") || has("llap") || has("clap") || has("thinbox") || has("tag")) return 0;
  let w: number;
  if (typeof n.text === "string" && !n.children) w = symbol(n);
  else if (has("nulldelimiter")) w = 0.12;
  else if (st.width) w = em(st.width);
  else {
    const kids: number[] = (n.children ?? []).map(widthOf);
    if (has("vlist") || has("vlist-t") || has("vbox")) w = Math.max(0, ...kids);
    else if (has("katex-html")) {   // \\ outside an environment starts a new line
      let cur = 0;
      w = 0;
      (n.children as any[]).forEach((c, i) => { if (c.classes?.includes("newline")) cur = 0; else w = Math.max(w, (cur += kids[i])); });
    } else w = kids.reduce((a, b) => a + b, 0);
    w = Math.max(w, em(st.minWidth));
  }
  // Padding and borders the stylesheet gives by class, then those in the node's own style.
  if (has("x-arrow-pad")) w += 1;
  if (has("cd-arrow-pad")) w += 0.83334;
  if (has("boxpad")) w += 0.6;
  if (has("fbox") || has("fcolorbox")) w += 0.08;
  if (has("root")) w += 0.2777777 - 0.5555555;
  w += em(st.marginLeft) + em(st.marginRight) + em(st.paddingLeft) + em(st.paddingRight) + em(st.borderLeftWidth) + em(st.borderRightWidth);
  const reset = cls.find((c) => /^reset-size\d+$/.test(c)), size = cls.find((c) => /^size\d+$/.test(c));
  return reset && size ? (w * SIZES[+size.slice(4) - 1]) / SIZES[+reset.slice(10) - 1] : w;
}

/** Estimated width of a display, in ems of the formula's font; null when it does not parse. */
export function mathWidth(tex: string, macros: Record<string, any> = {}): number | null {
  try {
    // A copy of the macros: what the formula defines is left for the render that follows.
    return widthOf((katex as any).__renderToHTMLTree(tex, { displayMode: true, macros: { ...macros }, throwOnError: true, strict: "ignore", trust: false }));
  } catch { return null; }
}

// The page (base.css): the column is --width less 16px of padding on each side; text is 1.0625rem
// and math 1.08 times that; a display's number takes 3rem on its right and as much on its left.
const PAD = 32, EM = 16 * 1.0625 * 1.08, EQNO = 96;
const TOLERANCE = 1.02;   // a display within 2% of the column gets no warning

/** check: warns when a display is wider than the column (math.width; false switches it off). */
export function checkWidth(ctx: Ctx | undefined, tex: string, line: number | undefined, numbered: boolean) {
  if (!ctx?.measure) return;
  const page = lengthPx(ctx.settings.math?.width);
  if (page === null) return;
  const column = page - PAD - (numbered ? EQNO : 0);
  const w = mathWidth(tex, ctx.macros);
  if (w === null || w * EM <= column * TOLERANCE) return;
  const over = w * EM - column;
  diag(ctx, "warning", `display math is about ${Math.round(over)}px (${Math.round((100 * over) / column)}%) wider than the ${numbered ? "column beside its number" : "column"}: break it into lines, or set math.width`, line);
}
