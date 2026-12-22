// mdplus plugin: ```dot (or ```graphviz) blocks drawn by Graphviz, compiled to WebAssembly, as SVG.
// The drawing takes the page's colours: Graphviz's default black becomes the text colour and its
// white background goes, so a diagram reads in light and dark themes. Colours you name stay.
//
//   ```dot {engine=neato}      layout engines: dot (default), neato, fdp, sfdp, circo, twopi, osage
import { Graphviz } from "@hpcc-js/wasm-graphviz";

const ENGINES = ["dot", "neato", "fdp", "sfdp", "circo", "twopi", "osage", "patchwork"];
// Sans-serif labels by default (the graph's own attributes, written after, override these). Put on the
// graph's first line, so Graphviz's line numbers stay those of the block.
const DEFAULTS = 'graph [fontname="Helvetica,Arial,sans-serif"] node [fontname="Helvetica,Arial,sans-serif"] edge [fontname="Helvetica,Arial,sans-serif"] ';

let gv;

export default {
  async load() { gv = await Graphviz.load(); },

  render(src, block) {
    const engine = block.attrs.engine ?? "dot";
    if (!ENGINES.includes(engine)) return { diags: [{ level: "error", message: `unknown engine "${engine}" (one of ${ENGINES.join(", ")})` }] };
    const input = src.replace(/^(\s*(?:strict\s+)?(?:di)?graph\b(?:[^{"]|"(?:\\[\s\S]|[^"\\])*")*\{)/i, `$1${DEFAULTS}`);
    let svg;
    try { svg = gv.layout(input, "svg", engine); }
    catch (e) {
      const message = String(e?.message ?? e).trim(), line = /\bline (\d+)/.exec(message);
      return { diags: [{ level: "error", message, line: line ? +line[1] : undefined }] };
    }
    return { svg: themed(svg) };
  },
};

/** Graphviz's black in the page's colours, its white background and its comments out. What lies on a
 *  fill the author chose (a filled node or cluster, a bgcolor) keeps Graphviz's black: the page's
 *  light text would not read there. So does a black fill with a label on it. */
export function themed(svg) {
  const texts = [...svg.matchAll(/<text\b[^>]*>/g)].map((m) => box(m[0]));
  const fills = [];   // the author's fills so far: Graphviz draws what is on top later
  let first = true;
  return svg
    .replace(/<!--[\s\S]*?-->\n?/g, "")
    .replace(/<(polygon|ellipse|path|polyline|text)\b[^>]*>/g, (tag, name) => {
      if (first) {
        first = false;
        if (tag.startsWith('<polygon fill="white" stroke="none"')) return tag.replace('"white"', '"none"');   // the background
      }
      const b = box(tag), over = fills.some((f) => within(b, f)), fill = /\bfill="([^"]*)"/.exec(tag)?.[1];
      if (name === "text") return fill || !over ? tag.replace('fill="black"', over ? 'fill="black"' : 'fill="currentColor"') : tag.replace("<text ", '<text fill="black" ');
      const chosen = fill && fill !== "none" && fill !== "transparent" && (fill !== "black" || texts.some((t) => within(t, b)));
      if (chosen) fills.push(b);
      return over ? tag : tag.replace(/\b(fill|stroke)="black"/g, (m, k) => (k === "fill" && chosen ? m : `${k}="currentColor"`));
    })
    .replace(/<svg /, '<svg fill="currentColor" ');   // text without a colour of its own
}

/** A tag's bounding box [x0, y0, x1, y1] (a text's is its anchor point). */
function box(tag) {
  const n = (k) => +(new RegExp(`\\b${k}="([^"]*)"`).exec(tag)?.[1] ?? 0);
  if (tag.startsWith("<text")) return [n("x"), n("y"), n("x"), n("y")];
  if (tag.startsWith("<ellipse")) return [n("cx") - n("rx"), n("cy") - n("ry"), n("cx") + n("rx"), n("cy") + n("ry")];
  const c = (/\s(?:points|d)="([^"]*)"/.exec(tag)?.[1].match(/-?[\d.]+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 1 < c.length; i += 2) b = [Math.min(b[0], c[i]), Math.min(b[1], c[i + 1]), Math.max(b[2], c[i]), Math.max(b[3], c[i + 1])];
  return b;
}
const within = (a, b) => a[0] >= b[0] - 0.5 && a[1] >= b[1] - 0.5 && a[2] <= b[2] + 0.5 && a[3] <= b[3] + 0.5;
