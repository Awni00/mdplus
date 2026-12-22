// Golden tests: test/golden/<feature>.md renders to test/golden/<feature>.html (the page
// content without the CSS shell and the theme toggle). UPDATE=1 npm test rewrites the expected files.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { prepare, render, rootOf } from "../dist/index.js";

const dir = path.join(import.meta.dirname, "golden");
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort()) {
  test(`golden: ${f}`, async () => {
    const file = path.join(dir, f), src = fs.readFileSync(file, "utf8");
    await prepare(src, file);
    const r = render(src, file, { images: "link" });
    const actual = rootOf(r.html).replace(/<button class="theme-toggle".*?<\/button>\n/s, "").replace('<header class="title-block empty">\n</header>\n', "").trim() + "\n";
    const expected = file.replace(/\.md$/, ".html");
    const errors = r.diags.filter((d) => d.level === "error");
    assert.deepEqual(errors, [], `${f} has errors`);
    if (process.env.UPDATE || !fs.existsSync(expected)) fs.writeFileSync(expected, actual);
    else assert.equal(actual, fs.readFileSync(expected, "utf8"));
  });
}

test("page: one theme toggle, in the breadcrumb's row, else before the title, else alone in the header", () => {
  const header = (src, nav) => {
    const root = rootOf(render(src, "/n/a.md", { nav }).html);
    assert.equal(root.split('class="theme-toggle"').length, 2, "one, in the part that serve swaps");
    return root.match(/<header.*?<\/header>/s)[0].replace(/<svg.*?<\/svg>\n?/gs, "").replace(/ (type|aria-label|title)="[^"]*"/g, "");
  };
  const toggle = '<button class="theme-toggle">\n</button>', crumbs = [{ name: "n", href: "/" }];
  assert.equal(header("# T\n"), `<header class="title-block">\n${toggle}\n<h1 class="title">T</h1>\n</header>`);
  assert.equal(header("Text.\n"), `<header class="title-block empty">\n${toggle}\n</header>`);
  const row = (goto) => `<div class="crumb-row">\n<nav class="crumbs"${goto ? ' data-file="a.md"' : ""}><a href="/">n</a></nav>\n<div class="crumb-acts">${goto}${toggle}</div>\n</div>\n`;
  const goto = '<button class="goto">Go to note <kbd>/</kbd></button>';
  assert.equal(header("# T\n", { crumbs, file: "a.md" }), `<header class="title-block">\n${row(goto)}<h1 class="title">T</h1>\n</header>`);
  assert.equal(header("# T\n", { crumbs }), `<header class="title-block">\n${row("")}<h1 class="title">T</h1>\n</header>`);
  assert.equal(header("Text.\n", { crumbs, file: "a.md" }), `<header class="title-block bare">\n${row(goto)}</header>`);
});
