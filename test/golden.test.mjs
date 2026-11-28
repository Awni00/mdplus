// Golden tests: test/golden/<feature>.md renders to test/golden/<feature>.html (the page
// content without the CSS shell). UPDATE=1 npm test rewrites the expected files.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { render, rootOf } from "../dist/index.js";

const dir = path.join(import.meta.dirname, "golden");
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort()) {
  test(`golden: ${f}`, () => {
    const file = path.join(dir, f);
    const r = render(fs.readFileSync(file, "utf8"), file, { images: "link" });
    const actual = rootOf(r.html).trim() + "\n";
    const expected = file.replace(/\.md$/, ".html");
    const errors = r.diags.filter((d) => d.level === "error");
    assert.deepEqual(errors, [], `${f} has errors`);
    if (process.env.UPDATE || !fs.existsSync(expected)) fs.writeFileSync(expected, actual);
    else assert.equal(actual, fs.readFileSync(expected, "utf8"));
  });
}
