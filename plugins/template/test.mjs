import assert from "node:assert/strict";
import { test } from "node:test";
import plugin from "./index.mjs";

test("template: capitals, a size attribute, a warning per empty line", async () => {
  await plugin.load();
  const block = (attrs = {}) => ({ lang: "shout", attrs, classes: [], line: 1, readFile() {} });
  assert.deepEqual(plugin.render("hi <you>\n\nthere\n", block({ size: "2" })), {
    html: '<p style="font-size: 2em; font-weight: 700">HI &lt;YOU><br><br>THERE</p>',
    diags: [{ level: "warning", message: "an empty line", line: 2 }],
  });
  assert.match(plugin.render("x", block({ size: "big" })).diags[0].message, /size must be a positive number/);
});
