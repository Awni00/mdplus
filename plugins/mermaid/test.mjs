import assert from "node:assert/strict";
import { test } from "node:test";
import plugin from "./index.mjs";

await plugin.load();

test("mermaid: light and dark drawings, the page's theme picking one; no script", () => {
  const { html, diags } = plugin.render("sequenceDiagram\n  Reader->>Page: opens");
  assert.deepEqual(diags, []);
  assert.match(html, /^<style>\.mm-dark\{display:none\}.*:root\[data-theme=dark\] \.mm-light\{display:none\}<\/style><div class="mm-light"><svg [^>]*class="mermaid mermaid-sequence"/);
  assert.match(html, /<\/div><div class="mm-dark"><svg /);
  assert.match(html, /<div class="mm-dark">[\s\S]*<rect class="actor" fill="var\(--_ab\)"/, "dark participants are dark");
  assert.doesNotMatch(html, /<script/);
  assert.match(plugin.render("flowchart LR\n  A --> B").html, /mermaid-flowchart/);
});

test("mermaid: a diagram may choose its own theme", () => {
  for (const theme of ["forest", "neutral", "base"]) assert.deepEqual(plugin.render(`%%{init: {"theme":"${theme}"}}%%\nflowchart LR\n  A --> B`).diags, [], theme);
});

test("mermaid: errors name their line", () => {
  assert.deepEqual(plugin.render("flowchart LR\n  A --> B\n  B -->> ]").diags, [{ level: "error", message: "Expected a node id, got `>`.", line: 3 }]);
  assert.match(plugin.render("notadiagram").diags[0].message, /No diagram type detected/);
});
