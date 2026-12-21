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
    const input = src.replace(/^(\s*(?:strict\s+)?(?:di)?graph\b[^{]*\{)/i, `$1${DEFAULTS}`);
    let svg;
    try { svg = gv.layout(input, "svg", engine); }
    catch (e) {
      const message = String(e?.message ?? e).trim(), line = /\bline (\d+)/.exec(message);
      return { diags: [{ level: "error", message, line: line ? +line[1] : undefined }] };
    }
    return { svg: themed(svg) };
  },
};

/** Graphviz's black and white in the page's colours, and its comments out. A node or cluster filled
 *  with a colour keeps Graphviz's black text, which the page's light text would not read on. */
export function themed(svg) {
  return svg
    .replace(/<!--[\s\S]*?-->\n?/g, "")
    .replace(/<polygon fill="white" stroke="none"/, '<polygon fill="none" stroke="none"')   // the background
    .replace(/(fill|stroke)="black"/g, '$1="currentColor"')
    .replace(/<g id="[^"]*" class="(?:node|cluster)">[\s\S]*?<\/g>/g, (g) =>
      /<(?:ellipse|polygon|path) fill="(?!none"|currentColor")[^"]+"/.test(g) ? g.replace(/<text (?![^>]*\bfill=)/g, '<text fill="black" ') : g)
    .replace(/<svg /, '<svg fill="currentColor" ');   // text without a colour of its own
}
