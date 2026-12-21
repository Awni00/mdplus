import assert from "node:assert/strict";
import { test } from "node:test";
import plugin from "./index.mjs";

await plugin.load();
const block = (attrs = {}) => ({ lang: "dot", attrs, classes: [], line: 1, readFile() {} });

test("graphviz: an SVG in the page's colours, sans-serif, without Graphviz's prolog and comments", () => {
  const { svg } = plugin.render('digraph { a -> b [label="x"]; b [style=filled, fillcolor=lightblue] }', block());
  assert.match(svg, /^<\?xml/, "mdplus strips the prolog itself");
  assert.doesNotMatch(svg, /<!--/);
  assert.match(svg, /<svg fill="currentColor" width=/);
  assert.doesNotMatch(svg, /stroke="black"|<(ellipse|polygon|path) fill="black"|fill="white"/);
  assert.match(svg, /fill="lightblue"/, "named colours stay");
  assert.match(svg, /fill="lightblue"[^>]*\/>\n<text fill="black" /, "a filled node keeps black text");
  assert.match(svg, /<text xml:space="preserve" text-anchor="middle" x="27" y="-\d/, "an unfilled node's text takes the page's colour");
  assert.match(svg, /font-family="Helvetica,Arial,sans&#45;serif"/);
});

test("graphviz: a graph's own font wins; other engines; errors name their line", () => {
  assert.match(plugin.render('graph { fontname="Courier"; node [fontname="Courier"]; a -- b }', block()).svg, /font-family="Courier,/);
  assert.match(plugin.render("graph { a -- b -- c -- a }", block({ engine: "circo" })).svg, /<svg/);
  assert.deepEqual(plugin.render("digraph {\n  a -> \n}", block()).diags, [{ level: "error", message: "syntax error in line 3 near '}'", line: 3 }]);
  assert.match(plugin.render("graph {}", block({ engine: "nope" })).diags[0].message, /unknown engine "nope"/);
});
