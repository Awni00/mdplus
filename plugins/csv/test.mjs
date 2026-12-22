import assert from "node:assert/strict";
import { test } from "node:test";
import plugin, { parse } from "./index.mjs";

const block = (attrs = {}, lang = "csv", files = {}) => ({ lang, attrs, classes: [], line: 1, readFile: (p) => { if (!(p in files)) throw new Error(`cannot read ${p}`); return files[p]; } });
const R = ' style="text-align: right; font-variant-numeric: tabular-nums"';

test("csv: RFC 4180 fields; blank lines skipped; CRLF", () => {
  assert.deepEqual(parse('a,b\r\n"x, y","he said ""hi"""\n\n"two\nlines",3\n').rows, [["a", "b"], ["x, y", 'he said "hi"'], ["two\nlines", "3"]]);
  assert.deepEqual(parse('a,"b\nc', ",").error, { message: "a quoted field is not closed", line: 1 });
});

test("csv: a header row, numeric columns right-aligned, ragged rows padded, HTML escaped", () => {
  const { html } = plugin.render("opt,acc\nsgd,0.91\n<b>,1e-3\nx\n", block());
  assert.equal(html, `<table><thead><tr><th>opt</th><th${R}>acc</th></tr></thead><tbody><tr><td>sgd</td><td${R}>0.91</td></tr><tr><td>&lt;b&gt;</td><td${R}>1e-3</td></tr><tr><td>x</td><td${R}></td></tr></tbody></table>`);
  assert.doesNotMatch(plugin.render("a,b\n1,2\n", block({ header: "false" })).html, /<thead>/);
});

test("csv: tsv, other separators, files, and errors", () => {
  assert.match(plugin.render("a\tb\n1\t2\n", block({}, "tsv")).html, /<th[^>]*>a<\/th><th[^>]*>b<\/th>/);
  assert.match(plugin.render("a;b\n1;2\n", block({ sep: ";" })).html, /<td[^>]*>2<\/td>/);
  assert.match(plugin.render("", block({ file: "d.csv" }, "csv", { "d.csv": "k,v\nlr,0.1\n" })).html, /<td>lr<\/td>/);
  assert.throws(() => plugin.render("", block({ file: "none.csv" })), /cannot read none.csv/);
  assert.deepEqual(plugin.render("\n\n", block()).diags, [{ level: "error", message: "the block has no rows" }]);
  assert.deepEqual(plugin.render("a,b\n", block({ sep: "ab" })).diags[0].message, 'sep must be one character or "tab", not "ab"');
});
