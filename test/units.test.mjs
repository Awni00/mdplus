// Unit tests: .sty conversion, BibTeX, config discovery and precedence.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import vm from "node:vm";
import katex from "katex";
import { convertSty, globToRegExp, loadMacros, parseBib, render, resolveSettings, splice } from "../dist/index.js";

const fx = path.join(import.meta.dirname, "fixtures");
const tex = (s, macros, display = false) =>
  katex.renderToString(s, { macros: { ...macros }, displayMode: display, throwOnError: true, output: "mathml" })
    .replace(/<annotation.*<\/annotation>/s, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

test("sty: the fixture macro files convert, except the vector loop", () => {
  const { macros, diags } = loadMacros([`${fx}/macros.sty`, `${fx}/lettermacros.sty`], {});
  assert.equal(diags.length, 1);
  assert.match(diags[0].message, /loop/);
  const cases = {
    "\\Ren<\\alpha>[P](X)": "H α P ( X )", // d<> o with \IfNoValueF / \IfNoValueTF
    "\\Ren(X)": "H ( X )",
    "\\Lnorm{g}": "∥ g ∥ L 2 ( μ )", // s D<>{} O{} G{}: defaults
    "\\Lnorm*<1>[\\nu]{g}": "∥ g ∥ L 1 ( ν )",
    "\\Lnorm": "∥ f ∥ L 2 ( μ )",
    "\\pinv{A} \\pinv+{A}": "A − 1 A +", // t+ with \IfBooleanT / \IfBooleanF
    "\\indep \\indep[Z]": "⊥ ⁣ ⁣ ⁣ ⊥ ⊥ ⁣ ⁣ ⁣ ⊥ Z", // \IfValueF / \IfNoValueF
    "\\diffp{f}{x} \\diffp[2]{f}{x}": "∂ f ∂ x ∂ 2 f ∂ x 2", // \newcommand with an optional first argument
    "A\\transp \\evalat{x=0}": "A ⊤ ∣ x = 0", // \def, with and without parameters
    "\\Div<\\beta>(P \\| Q)": "D ( β ) ( P ∥ Q )",
    "\\paren*{x}": "( x )",
    "\\set{x \\given x>0}": "{ x ∣ x &gt; 0 }",
    "\\Expect[x \\sim D]{f}": "E x ∼ D [ f ]",
    "\\Expect_\\star[X]": "E ⋆ [ X ]",
    "\\Prob[x \\sim D]_0*{A \\given B}": "P x ∼ D 0 [ A | B ]",
    "\\inner{u}{v}": "⟨ u , v ⟩",
    "\\calA + \\bfx": "A + x",
    "\\argmin_x f": "arg min ⁡ x f",
  };
  for (const [src, out] of Object.entries(cases)) assert.equal(tex(src, macros), out, src);
});

test("sty: plain, optional-argument and unsupported definitions", () => {
  const c = convertSty(String.raw`
    \newcommand{\a}{A} \def\b{B} \DeclareMathOperator*{\c}{c}
    \newcommand{\d}[2][x]{#1/#2} \NewDocumentCommand{\e}{s m}{\IfBooleanTF{#1}{S}{N}#2}
    \NewDocumentCommand{\f}{v}{x} % comment \newcommand{\g}{G}
  `);
  assert.equal(c.plain.get("\\a"), "A");
  assert.equal(c.plain.get("\\b"), "B");
  assert.equal(c.plain.get("\\c"), "\\operatorname*{c}");
  assert.ok(!c.plain.has("\\g"));
  assert.deepEqual(c.skipped, ['\\f (unsupported xparse argument type "v")']);
  const { macros } = loadMacros([], {});
  for (const defs of c.gdefs.values()) katex.renderToString(defs.join(""), { macros, globalGroup: true });
  assert.equal(tex("\\d{y}", macros), "x / y");
  assert.equal(tex("\\d[z]{y}", macros), "z / y");
  assert.equal(tex("\\e*{1} \\e{2}", macros), "S 1 N 2");
});

test("bib: fields, names, strings and accents", () => {
  const { entries } = parseBib(fs.readFileSync(`${fx}/refs.bib`, "utf8"));
  assert.equal(entries.size, 4);
  const e = entries.get("erm");
  assert.equal(e.fields.booktitle, "Advances in Neural Information Processing Systems");
  assert.deepEqual(e.authors.map((a) => a[1]), ["Doe", "Roe", "Smith"]);
  assert.deepEqual(entries.get("cover").authors[0], ["Thomas M.", "Cover"]);
});

const refsBib = (authors) => Object.entries(authors).map(([k, a]) => `@book{${k}, author = {${a}}, title = {T}, date = {2000}}\n`).join("");

test("bib: biblatex's extended name format", () => {
  const cases = {
    "family=Geer, given=Sara, prefix=van de, useprefix=true": [["Sara", "van de Geer"]],
    "useprefix = True, prefix=van de,Given=Sara, family = Geer": [["Sara", "van de Geer"]], // any order, case and spaces
    "useprefix=true,prefix=van,family=Erven,given=Tim and Doe, Jane": [["Tim", "van Erven"], ["Jane", "Doe"]],
    "family=Alembert, given=Jean, prefix=d', useprefix=true": [["Jean", "d'Alembert"]],
    "family=Vaart, given=Aad W., prefix=van der, useprefix=false": [["Aad W.", "Vaart", { prefix: "van der" }]],
    "family=Vaart, given=Aad W., prefix=van der": [["Aad W.", "Vaart", { prefix: "van der" }]], // false is the default
    '"family={Robert and Sons, Inc.}"': [["", "Robert and Sons, Inc."]],
    '"family=Robert, Inc.", given=Al and Doe, Jane': [["Al", "Robert, Inc."], ["Jane", "Doe"]],
    "given=Al, family={Robert, Inc.}": [["Al", "Robert, Inc."]],
    "given=Plato and given=Louis, suffix=XIV": [["", "Plato"], ["", "Louis", { suffix: "XIV" }]],
    "family=, given= and family={}, given=Plato": [["", ""], ["", "Plato"]],
    "family=Doe, given={}": [["{}", "Doe", { initials: "" }]],
    "family=Rousse, given=Jean Yu, given-i=J{Yu}, id=x": [["Jean Yu", "Rousse", { initials: "J. Yu." }]],
    "family=Rousse, given=Yulia S., given-i={{Yu}S}": [["Yulia S.", "Rousse", { initials: "Yu. S." }]],
    "family=Doe, given=E\u0301ric, given-i=E\u0301": [["E\u0301ric", "Doe", { initials: "\u00c9." }]], // an accent of its own
    "nosortothers=true and useprefix= and family=Geer, given=Sara, prefix=van de": [["Sara", "van de Geer"]],
    // Ordinary names, as before.
    "Doe, Jane and Thomas M. Cover and UniqueID=42 and {A = B} and van der Vaart, Aad W.": [["Jane", "Doe"], ["Thomas M.", "Cover"], ["", "UniqueID=42"], ["", "{A = B}"], ["Aad W.", "van der Vaart"]],
  };
  for (const [src, out] of Object.entries(cases)) assert.deepEqual(parseBib(refsBib({ k: src })).entries.get("k").authors, out, src);
});

test("bib: extended names in citations and in the list of references", () => {
  const authors = {
    geer: "family=Geer, given=Sara, prefix=van de, useprefix=true",
    vaart: "prefix=van der, given=A. W., family=Vaart",
    ghosal: "Ghosal, Subhashis and family=Vaart, given=Aad W., prefix=van der, useprefix=false",
    erven: "family=Erven, given=Tim, prefix=van, useprefix=true and Harremoës, Peter",
    king: "family=King, given=Martin Luther, suffix=Jr., prefix=von",
    rousse: "family=Rousse, given={Jean Pierre}, prefix=de la, prefix-i=d and family=Yu, given=Jean Pierre, given-i=J{Pi}",
    firm: '"family={Robert and Sons, Inc.}"',
    plain: "Doe, Jane-Ann M. and Cover, Thomas",
  };
  const show = {
    geer: ["van de Geer", "van de Geer, S."],
    vaart: ["Vaart", "Vaart, A. W. van der"],
    ghosal: ["Ghosal and Vaart", "Ghosal, S. and Vaart, A. W. van der"],
    erven: ["van Erven and Harremoës", "van Erven, T. and Harremoës, P."],
    king: ["King", "King Jr., M. L. von"],
    rousse: ["Rousse and Yu", "Rousse, J. de la and Yu, J. Pi."],
    firm: ["Robert and Sons, Inc.", "Robert and Sons, Inc."],
    plain: ["Doe and Cover", "Doe, J.-A. M. and Cover, T."],
  };
  const root = tree({ "mdplus.yaml": "bibliography: refs.bib\n", "refs.bib": refsBib(authors) });
  const note = Object.keys(authors).map((k) => `[@${k}]\n`).join("\n"), text = (html) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
  const list = (html) => Object.fromEntries([...html.matchAll(/<li id="ref-(\w+)"[^>]*>(.*?)<\/li>/g)].map((m) => [m[1], text(m[2])]));
  const page = render(note, path.join(root, "n.md"));
  assert.deepEqual(page.diags, []);
  for (const [k, [cite, full]] of Object.entries(show)) {
    assert.ok(text(page.html).includes(`(${cite}, 2000)`), `${k}: ${cite}`);
    assert.equal(list(page.html)[k], `${full} (2000). T.`);
  }
  // Sorted by the name that is cited.
  assert.deepEqual(Object.keys(list(page.html)), ["plain", "ghosal", "king", "firm", "rousse", "vaart", "geer", "erven"]);
  const numbered = render(`---\ncitations: numbered\n---\n${note}`, path.join(root, "n.md"));
  assert.equal(list(numbered.html).ghosal, "Ghosal, S. and Vaart, A. W. van der. T. 2000.");
  assert.equal(list(numbered.html).geer, "van de Geer, S. T. 2000.");
});

test("glob", () => {
  assert.ok(globToRegExp(".tasks/**").test(".tasks/a/b.md"));
  assert.ok(globToRegExp("**/*.md").test("x.md"));
  assert.ok(globToRegExp("notes/{a,b}/*.md").test("notes/b/x.md"));
  assert.ok(!globToRegExp("notes/*.md").test("notes/a/x.md"));
});

function tree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-test-"));
  fs.mkdirSync(path.join(root, ".git"));
  for (const [p, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    fs.writeFileSync(path.join(root, p), text);
  }
  return root;
}

test("config: nearest wins, scopes, front matter, --set, sources", () => {
  const root = tree({
    "mdplus.yaml": "toc: true\ncitations: numbered\nscopes:\n  - paths: ['.tasks/**']\n    toc: false\n    numbering: { sections: true }\n",
    ".tasks/a/plan.md": "---\ncitations: author-year\n---\n",
    "sub/.mdplus/config.yaml": "macros: { define: { '\\x': 'X' } }\n",
    "sub/note.md": "",
  });
  const plan = path.join(root, ".tasks/a/plan.md");
  const r = resolveSettings(plan, fs.readFileSync(plan, "utf8"), { set: ["numbering.theorems=separate"] });
  assert.equal(r.settings.toc, false);
  assert.equal(r.settings.citations, "author-year");
  assert.equal(r.settings.numbering.sections, true);
  assert.equal(r.settings.numbering.theorems, "separate");
  assert.equal(r.sources.get("toc"), `${path.join(root, "mdplus.yaml")} (scope .tasks/**)`);
  assert.equal(r.sources.get("citations"), "front matter");
  assert.equal(r.sources.get("numbering.theorems"), "--set");
  const sub = resolveSettings(path.join(root, "sub/note.md"), "");
  assert.equal(sub.config, path.join(root, "sub/.mdplus/config.yaml"));
  assert.equal(sub.settings.toc, false); // nearest config wins: the root one is not merged
  assert.equal(sub.settings.macros.define["\\x"], "X");
});

test("frontmatter.allow: declared keys get no warning and are not settings; a typo still warns; a note cannot declare its own", () => {
  const root = tree({
    "mdplus.yaml": "frontmatter: { allow: [status, related] }\nscopes:\n  - paths: ['plans/**']\n    frontmatter: { allow: owner }\n",
    "a.md": "", "plans/p.md": "",
  });
  const at = (file, yaml) => resolveSettings(path.join(root, file), `---\n${yaml}\n---\n`);
  const ok = at("a.md", "title: T\nstatus: draft\nrelated: [b.md]");
  assert.deepEqual(ok.diags, []);
  assert.equal(ok.settings.title, "T");
  assert.ok(!("status" in ok.settings) && !ok.sources.has("status") && !ok.sources.has("related"));
  assert.deepEqual(at("a.md", "status: draft\nbibliografy: refs.bib\nowner: me").diags.map((d) => d.message),
    ['unknown setting "bibliografy" in front matter', 'unknown setting "owner" in front matter']);
  // a scope's list replaces the config's, as lists do
  assert.deepEqual(at("plans/p.md", "owner: me\nstatus: draft").diags.map((d) => d.message), ['unknown setting "status" in front matter']);
  // without a config, as before
  assert.deepEqual(resolveSettings("", "---\nstatus: draft\n---\n", { config: path.join(root, "none.yaml") }).diags.map((d) => d.message).filter((m) => /status/.test(m)),
    ['unknown setting "status" in front matter']);
  // in front matter the setting does nothing
  const self = at("a.md", "frontmatter: { allow: [owner] }\nowner: me").diags.map((d) => d.message);
  assert.match(self[0], /unknown setting "owner" in front matter/);
  assert.match(self[1], /"frontmatter" has no effect in front matter/);
  // a declared name that is a real setting stays a setting
  const cfg = path.join(tree({ "c.yaml": "frontmatter: { allow: [toc] }\n" }), "c.yaml");
  assert.equal(resolveSettings("", "---\ntoc: true\n---\n", { config: cfg }).settings.toc, true);
  // in a section file too, where other keys are reported as ignored
  fs.writeFileSync(path.join(root, "main.md"), "# M\n\n[S](s.md){.include}\n\n[U](u.md){.include}\n");
  fs.writeFileSync(path.join(root, "s.md"), "---\nstatus: draft\n---\n\n# S\n");
  fs.writeFileSync(path.join(root, "u.md"), "---\nstatus: draft\ntoc: true\n---\n\n# U\n");
  assert.deepEqual(render(fs.readFileSync(path.join(root, "main.md"), "utf8"), path.join(root, "main.md")).diags.map((d) => d.message),
    ["front matter of an included file is ignored: toc (shared settings belong in the note's front matter or the config)"]);
  const set = (v) => resolveSettings("", "", { set: [v] });
  assert.match(set("frontmatter=3").diags[0].message, /frontmatter must be a mapping/);
  assert.match(set("frontmatter={ allow: [status, 3] }").diags[0].message, /frontmatter\.allow must be a list of front-matter keys, not 3/);
  assert.deepEqual(set("frontmatter={ allow: [status, 3] }").settings.frontmatter.allow, ["status"]);
  assert.match(set("frontmatter={ alow: [x] }").diags[0].message, /unknown setting "frontmatter.alow"/);
});

test("math.width: a length in rem or px, or false", () => {
  const set = (v) => resolveSettings("", "", { set: [v] });
  assert.equal(set("toc=true").settings.math.width, "44rem");
  for (const v of ["math.width=50rem", "math.width=640px", "math.width=false"]) assert.deepEqual(set(v).diags, [], v);
  for (const v of ["math.width=wide", "math.width=40", "math.width=40em", "math.width=0rem", "math.width=true"])
    assert.match(set(v).diags[0].message, /math\.width must be a length in rem or px such as 44rem, or false/, v);
  assert.equal(set("math.width=wide").settings.math.width, "44rem");
  assert.match(set("math=3").diags[0].message, /math must be a mapping/);
  assert.match(set("math={ widht: 40rem }").diags[0].message, /unknown setting "math.widht"/);
});

test("config: both forms in one folder is an error; discovery stops at the git root", () => {
  const root = tree({ "mdplus.yaml": "toc: true\n", ".mdplus/config.yaml": "toc: false\n", "repo/.git/HEAD": "", "repo/n.md": "" });
  assert.match(resolveSettings(path.join(root, "n.md"), "").diags[0].message, /both/);
  assert.equal(resolveSettings(path.join(root, "repo/n.md"), "").settings.toc, false);
});

test("tooltips: script and CSS only on pages with data-tip links; switches by category", () => {
  const note = "See @thm:x.\n\n::: theorem {#thm:x}\nT.\n:::\n";
  const on = render(note, "");
  assert.match(on.html, /<a class="ref" href="#thm:x" data-tip>/);
  assert.match(on.html, /mdplus-tip/);
  const off = render("---\ntooltips: { theorems: false }\n---\n" + note, "");
  assert.match(off.html, /<a class="ref" href="#thm:x">/);
  assert.doesNotMatch(off.html, /mdplus-tip/);
  assert.doesNotMatch(render("Plain text.\n", "").html, /mdplus-tip/);
  const bad = resolveSettings("", "---\ntooltips: { figure: false, tables: no }\n---\n");
  assert.deepEqual(bad.diags.map((d) => d.level), ["error", "warning"]); // tables: no (a string), then the unknown key
  assert.equal(resolveSettings("", "---\ntooltips: false\n---\n").diags[0].level, "error");
});

test("tooltips: set from a config scope; numbered entries end initials and titles with one stop", () => {
  const root = tree({
    "mdplus.yaml": "bibliography: refs.bib\ncitations: numbered\nscopes: [{ paths: ['a/**'], tooltips: { citations: false } }]\n",
    "refs.bib": "@article{q, author = {Doe, Jane}, title = {Is it?}, journal = {J}, year = {2020}}\n",
    "a/n.md": "See @q.\n", "b/n.md": "See @q.\n",
  });
  const a = render("See @q.\n", path.join(root, "a/n.md")), b = render("See @q.\n", path.join(root, "b/n.md"));
  assert.deepEqual([...a.diags, ...b.diags], []);
  assert.match(a.html, /<a class="cite" href="#ref-q">1<\/a>/);
  assert.doesNotMatch(a.html, /mdplus-tip/);
  assert.match(b.html, /<a class="cite" href="#ref-q" data-tip>1<\/a>/);
  assert.match(b.html, /Doe, J\. Is it\? <em>J<\/em>/);
});

test("tooltips: the VS Code extension contributes the tip script and stylesheet", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../vscode/package.json"), "utf8"));
  assert.ok(pkg.contributes["markdown.previewScripts"].includes("./dist/tips.js"));
  assert.ok(pkg.contributes["markdown.previewStyles"].includes("./dist/tips.css"));
  for (const f of ["tips.js", "tips.css"]) assert.ok(fs.existsSync(path.join(import.meta.dirname, "../vscode/dist", f)));
});

const citeNote = (files = {}) => path.join(tree({
  "mdplus.yaml": "bibliography: refs.bib\n",
  "refs.bib": "@article{yang, author = {Yang, A. and Liu, B. and Chen, C.}, title = {T}, journal = {J}, year = {2026}}\n", ...files,
}), "n.md");
const textOf = (html) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
const firstP = (src, file) => { const r = render(src, file); return (r.html.match(/<main>\s*<p[^>]*>(.*?)<\/p>/s) ?? [])[1]; };

test("citations: a textual citation takes a locator in brackets, @key [Thm. 6]", () => {
  const file = citeNote(), p = (src) => textOf(firstP(src, file));
  assert.equal(p("By @yang [Thm. 6] it holds.\n"), "By Yang et al. (2026, Thm. 6) it holds.");
  assert.match(firstP("By @yang [Thm. 6].\n", file), /<a class="cite" href="#ref-yang" data-tip>Yang et al\. \(2026, <span class="cite-loc">Thm\. 6<\/span>\)<\/a>\./);   // the locator may wrap, the rest of the link not
  assert.equal(p("By @yang[Thm. 6] and @yang [§ 2, eq. *x*]: yes.\n"), "By Yang et al. (2026, Thm. 6) and Yang et al. (2026, § 2, eq. x): yes.");
  assert.equal(p("[@yang, Thm. 6] and [see @yang, p. 3].\n"), "(Yang et al., 2026, Thm. 6) and (see Yang et al., 2026, p. 3).");
  assert.equal(p("---\ncitations: numbered\n---\nBy @yang [Thm. 6] and [@yang, Thm. 6].\n"), "By Yang et al. [1, Thm. 6] and [1, Thm. 6].");
  // Not a locator: a link, a footnote, more than one space, another line, an empty bracket, one with ; or @.
  const plain = "Yang et al. (2026)";
  assert.match(firstP("@yang [a link](https://example.org) stays.\n", file), /\(2026\)<\/a> <a href="https:\/\/example\.org">a link<\/a> stays/);
  assert.match(firstP("@yang [lab] stays.\n\n[lab]: https://example.org\n", file), /\(2026\)<\/a> <a href="https:\/\/example\.org">lab<\/a> stays/);
  assert.equal(p("@yang [a][b] c.\n"), `${plain} [a][b] c.`);
  assert.equal(p("@yang  [two spaces] and @yang\n[next line].\n"), `${plain} [two spaces] and ${plain} [next line].`);
  assert.equal(p("@yang [] and @yang [a; b] and @yang [see @yang].\n"), `${plain} [] and ${plain} [a; b] and ${plain} (see Yang et al., 2026).`);   // the last bracket is a citation of its own
  assert.match(p("@yang [^1] a.\n\n[^1]: Note.\n"), /^Yang et al\. \(2026\) \[?1\]? a\./);
  // A cross-reference takes none.
  assert.equal(p("@thm:x [Thm. 6].\n\n::: theorem {#thm:x}\nT.\n:::\n"), "Theorem 1 [Thm. 6].");
  assert.deepEqual(render("By @yang [Thm. 6].\n", file).diags, []);
});

test("citations and references inside a highlight or a suggestion render as outside it", () => {
  const file = citeNote(), thm = "\n\n::: theorem {#thm:x}\nT.\n:::\n";
  const cite = (loc = "") => `<a class="cite" href="#ref-yang" data-tip>Yang et al. (2026${loc && `, <span class="cite-loc">${loc}</span>`})</a>`, ref = '<a class="ref" href="#thm:x" data-tip>Theorem 1</a>';
  const p = (src) => firstP(src + thm, file);
  assert.match(p("{==@yang==}{>>@awni: Which one?<<} b."), new RegExp(`^<mark class="cm" data-a="\\d" data-t="0">${cite().replace(/[.()]/g, "\\$&")}</mark><span class="cm-thread"`));
  assert.equal(p("{==@yang==} b."), `<mark class="cm">${cite()}</mark> b.`);
  assert.equal(p("{==@thm:x==} and {==[@thm:x]==} b."), `<mark class="cm">${ref}</mark> and <mark class="cm">${ref}</mark> b.`);
  assert.equal(p("{==@yang [Thm. 6]==} [not this] b."), `<mark class="cm">${cite("Thm. 6")}</mark> [not this] b.`);
  assert.equal(p("{==by @yang==} [Thm. 6] b."), `<mark class="cm">by ${cite()}</mark> [Thm. 6] b.`);
  assert.match(p("{++@yang++} b."), new RegExp(`<ins class="sg-new">${cite().replace(/[.()]/g, "\\$&")}</ins>`));
  assert.match(p("{--@thm:x--} b."), new RegExp(`<del class="sg-old">${ref}</del>`));
  const sub = p("{~~@yang~>@thm:x~~} b.");
  assert.ok(sub.includes(`<del class="sg-old">${cite()}</del><ins class="sg-new">${ref}</ins>`), sub);
  // A comment's own text, after its author.
  assert.ok(p("A point.{>>@awni: @yang [p. 2] says so.<<}").includes(`</b>${cite("p. 2")} says so.`));
  // comments: hide keeps the text, rendered.
  assert.equal(firstP(`---\ncomments: hide\n---\n{==@yang==} and {~~@thm:x~>new~~} b.${thm}`, file), `${cite()} and ${ref} b.`);
  assert.deepEqual(render("{==@yang==} {++@thm:x++}" + thm, file).diags, []);
  // Still text: an email, and @ inside a word.
  assert.equal(textOf(p("a@yang and {==a@yang==}.")), "a@yang and a@yang.");
});

test("math: a formula and the punctuation after it share a no-break span", () => {
  const K = '<span class="katex">.*?</span></span></span></span>', p = (src) => firstP(src, "");
  const shape = (src) => p(src).replace(/<span class="katex">.*?<annotation[^>]*>(.*?)<\/annotation>.*?<\/span><\/span><\/span><\/span>/gs, "⟨$1⟩");
  assert.equal(shape("Sets $S$, and $T$. Then ($U$); so [$V$]: $W$ holds.\n"),
    'Sets <span class="nb">⟨S⟩,</span> and <span class="nb">⟨T⟩.</span> Then (<span class="nb">⟨U⟩);</span> so [<span class="nb">⟨V⟩]:</span> ⟨W⟩ holds.');
  // Only punctuation directly after the formula; the text is the same with and without the span.
  assert.equal(shape("$a$ , $b$-ary, $c$'s, *$d$*, $e$\n"), "⟨a⟩ , ⟨b⟩-ary, ⟨c⟩’s, <em>⟨d⟩</em>, ⟨e⟩");
  assert.equal(shape("$a$... and $$b$$, c\n").replace(/<span class="math-display">.*<\/span>, c/s, "D, c"), '<span class="nb">⟨a⟩…</span> and D, c');
  assert.match(p("$S$, ok\n"), new RegExp(`^<span class="nb">${K},</span> ok$`, "s"));
  assert.match(fs.readFileSync(path.join(import.meta.dirname, "../assets/base.css"), "utf8"), /\n\.nb \{ white-space: nowrap; \}\n\.nb > \.katex:has\(\.base \+ \.base\) \{ white-space: normal; \}\n/);
});

test("render: forward references and macro defs in front matter", () => {
  const r = render("---\nmacros: { define: { '\\R': '\\mathbb R' } }\n---\nSee @thm:x. $\\R$\n\n::: theorem {#thm:x}\nT.\n:::\n", "");
  assert.deepEqual(r.diags, []);
  assert.match(r.html, /<a class="ref" href="#thm:x" data-tip>Theorem 1<\/a>/);
});

test("render: typography makes quotes, dashes and ... only; (c), (r), 1..n and +- stay as typed", () => {
  const { html } = render('Options (a), (b), (c), (r), (tm); 1..n; a +- b; wait,, what?????\n\n"Q" x -- y x---y a...b `a -- b...`\n\nText {==here==}{>>@me: Options (a), (b), (c).<<}\n', "", {});
  assert.match(html, /<p>Options \(a\), \(b\), \(c\), \(r\), \(tm\); 1\.\.n; a \+- b; wait,, what\?\?\?\?\?<\/p>/);
  assert.match(html, /<p>“Q” x – y x—y a…b <code>a -- b\.\.\.<\/code><\/p>/);
  assert.match(html, /<b class="cm-by">me<\/b>Options \(a\), \(b\), \(c\)\.</);
});

test("proofs: + and - fold; proofs.fold sets the default; other kinds warn; bad values are errors", () => {
  const note = "::: proof\nP.\n:::\n";
  assert.match(render(note, "").html, /<div class="env env-proof">/);
  assert.match(render("---\nproofs: { fold: closed }\n---\n" + note, "").html, /<details class="env env-proof">\n<summary>/);
  assert.match(render("---\nproofs: { fold: open }\n---\n" + note, "").html, /<details class="env env-proof" open>/);
  assert.match(render("---\nproofs: { fold: open }\n---\n::: proof-\nP.\n:::\n", "").html, /<details class="env env-proof">/); // the marker wins
  const r = render("::: remark-\nR.\n:::\n", "");
  assert.match(r.html, /<div class="env env-remark">/);
  assert.match(r.diags[0].message, /only proofs fold/);
  assert.equal(resolveSettings("", "---\nproofs: { fold: sometimes }\n---\n").diags[0].level, "error");
  assert.equal(resolveSettings("", "---\nproofs: { folds: open }\n---\n").diags[0].level, "warning");
  assert.equal(resolveSettings("", "---\nproofs: closed\n---\n").diags[0].level, "error");
});

test("math: a numbered display puts its number beside the formula, not in it", () => {
  const h = render("$$\nx = 1\n$$ {#eq:a}\n").html;
  assert.match(h, /<div class="math-display numbered" id="eq:a"><div class="math-body">/);
  assert.match(h, /<\/div><span class="eqno">\(1\)<\/span><\/div>/);
  assert.doesNotMatch(h, /class="tag"/);
  assert.doesNotMatch(render("$$\nx = 1\n$$\n").html, /class="math-display numbered"/);
});

test("proofs: the last word or formula is glued to the tombstone; other endings are left alone", () => {
  assert.match(render("::: proof\nIt follows at once.\n:::\n").html, /It follows at <span class="qed-end">once\.<\/span><\/p>/);
  assert.match(render("::: proof\nHence $x = 1$\n:::\n").html, /Hence <span class="qed-end"><span class="katex">/);
  assert.match(render("::: proof\nHence $x = 1$.\n:::\n").html, /Hence <span class="qed-end"><span class="nb"><span class="katex">.*\.<\/span><\/span><\/p>/);
  assert.doesNotMatch(render("::: proof\nEnds in a list:\n\n- one\n:::\n").html, /class="qed-end"/);
  assert.doesNotMatch(render("::: theorem\nNot a proof.\n:::\n").html, /class="qed-end"/);
});

test("proofs: serve keeps the source lines of a sketch in a summary", () => {
  const r = render("::: proof-\nSketch: the idea.\n\nBody.\n:::\n", "", { sourceMap: true });
  assert.match(r.html, /<summary data-l="1,2">/);
});

// Includes: the splice, read from an in-memory folder.
const files = (map) => (abs) => { if (!(abs in map)) throw new Error("ENOENT"); return map[abs]; };
const inc = (src, map) => splice(src, "/n/main.md", files(map));

test("include: only a whole line, outside code, with the marker; paths from the including file", () => {
  const map = { "/n/a.md": "A text.", "/n/s/b.md": "B text, then [c](c.md){.include}", "/n/s/c.md": "C.", "/n/my file.md": "Spaced." };
  const r = inc("[A](a.md){.include}\n    [A](a.md){.include}\n```\n[A](a.md){.include}\n```\n[A](a.md)\n[B](s/b.md){.include}\n[S](<my file.md>){.include}\n", map);
  assert.deepEqual(r.diags, []);
  assert.equal(r.src, "\nA text.\n\n    [A](a.md){.include}\n```\n[A](a.md){.include}\n```\n[A](a.md)\n\nB text, then [c](c.md){.include}\n\n\nSpaced.\n\n");
  assert.deepEqual(r.files, ["/n/main.md", "/n/a.md", "/n/s/b.md", "/n/my file.md"], "an include not alone on its line is text");
  assert.equal(inc("No includes {.include} here.\n", map).src, "No includes {.include} here.\n");
  assert.equal(inc("Top.\r\n[A](a.md){.include}\r\nEnd.\r\n", map).src, "Top.\r\n\nA text.\n\nEnd.\r\n", "a CRLF file");
});

test("include: nesting, cycles, missing files and URLs; the line stays as written", () => {
  const map = { "/n/a.md": "[B](s/b.md){.include}", "/n/s/b.md": "B.\n[A](../a.md){.include}", "/n/s/c.md": "C." };
  const r = inc("[A](a.md){.include}\n[X](x.md){.include}\n[W](https://e.org/w.md){.include}\n", map);
  assert.deepEqual(r.diags.map((d) => [d.line, d.message]), [
    [4, "include cycle: a.md → s/b.md → a.md"],
    [7, "included file not found: x.md"],
    [8, "include of https://e.org/w.md: only local files can be included"],
  ]);
  assert.deepEqual(r.origin(3), { file: "/n/s/b.md", line: 1 });
  assert.match(r.src, /^\n\nB\.\n\[A\]\(\.\.\/a\.md\)\{\.include\}\n\n\n\[X\]/);
  assert.ok(r.files.includes("/n/x.md"), "a missing file is still followed (it may appear)");
});

test("include: front matter is dropped; settings in it get a warning", () => {
  const map = { "/n/a.md": "---\ntitle: A alone\n---\nA.", "/n/b.md": "---\ntitle: B\nmacros: { define: { R: x } }\n---\nB." };
  const r = inc("[A](a.md){.include}\n[B](b.md){.include}", map);
  assert.equal(r.src, "\nA.\n\n\nB.\n");
  assert.deepEqual(r.diags, [{ level: "warning", file: "/n/b.md", line: 1, message: "front matter of an included file is ignored: macros (shared settings belong in the note's front matter or the config)" }]);
  assert.deepEqual(r.origin(1), { file: "/n/a.md", line: 3 });
});

test("include: a block left open is closed at the file's end, with a warning", () => {
  const map = { "/n/a.md": "```js\ncode", "/n/b.md": "<!-- note\nhidden", "/n/c.md": "::::: theorem\nT.\n::: proof\nP.\n:::\n::: unknown", "/n/d.md": "::: theorem\nT.\n::: proof\nP.\n:::" };
  const r = inc("[A](a.md){.include}\n[B](b.md){.include}\n[C](c.md){.include}\n# After", map);
  assert.equal(r.src, "\n```js\ncode\n```\n\n\n<!-- note\nhidden\n-->\n\n\n::::: theorem\nT.\n::: proof\nP.\n:::\n::: unknown\n:::::\n\n# After");
  assert.deepEqual(r.diags.map((d) => [d.line, d.message]), [
    [2, "code block is not closed in a.md; it is closed at the end of the file"],
    [7, "HTML comment is not closed in b.md; it is closed at the end of the file"],
    [12, "::: block is not closed in c.md; it is closed at the end of the file"],
  ]);
  assert.equal(r.origin(4), null, "an inserted line has no origin");
  // As markdown-it reads it, the bare ::: closes the theorem and the proof inside it.
  assert.deepEqual(inc("[D](d.md){.include}", map).diags, []);
});

test("include: a footnote or link label defined in two files is an error at both", () => {
  const map = { "/n/a.md": "A.[^1]\n\n[^1]: In a.\n[ref]: https://a", "/n/b.md": "B.[^1]\n\n[^1]: In b.\n[Ref]: https://b" };
  const r = inc("Main.[^2]\n\n[^2]: Main's.\n\n[A](a.md){.include}\n[B](b.md){.include}", map);
  assert.deepEqual(r.diags.map((d) => [d.line, d.message]), [
    [8, "footnote [^1] is also defined in b.md: footnote and link labels are shared by all files of a note"],
    [14, "footnote [^1] is also defined in a.md: footnote and link labels are shared by all files of a note"],
    [9, "link definition [ref] is also defined in b.md: footnote and link labels are shared by all files of a note"],
    [15, "link definition [Ref] is also defined in a.md: footnote and link labels are shared by all files of a note"],
  ]);
});

test("include: line maps, and an edit of the spliced source mapped to one file", () => {
  const map = { "/n/a.md": "First a.\nSecond a.\n" };
  const main = "Top.\n\n[A](a.md){.include}\n\nEnd.\n";
  const r = inc(main, map);
  assert.equal(r.src, "Top.\n\n\nFirst a.\nSecond a.\n\n\n\nEnd.\n");
  assert.deepEqual([r.origin(0), r.origin(3), r.origin(4), r.origin(8)], [{ file: "/n/main.md", line: 0 }, { file: "/n/a.md", line: 0 }, { file: "/n/a.md", line: 1 }, { file: "/n/main.md", line: 4 }]);
  assert.deepEqual([r.lineOf("/n/a.md", 1), r.lineOf("/n/main.md", 2), r.lineOf("/n/x.md", 0)], [4, 7, null], "an include line goes to the next shown line");
  const at = (s) => r.src.indexOf(s);
  assert.deepEqual(r.toFile({ start: at("Second"), end: at("Second") + 6, text: "2nd" }), { file: "/n/a.md", start: 9, end: 15, text: "2nd" });
  assert.deepEqual(r.toFile({ start: at("End."), end: at("End."), text: "x " }), { file: "/n/main.md", start: main.indexOf("End."), end: main.indexOf("End."), text: "x " });
  assert.equal(r.toFile({ start: at("Second"), end: at("End."), text: "" }), null, "across files");
  assert.deepEqual(r.toFile({ start: at("a.\n\n\n\n") , end: at("a.\n\n\n\n") + 2, text: "A" }), { file: "/n/a.md", start: 16, end: 18, text: "A" });
});

test("numbering: runs through the note, or starts over in each section when sections are numbered", () => {
  const part = (k) => `## Part ${k}\n\n::: lemma {#lem:${k}}\nx\n:::\n\n| a |\n|---|\n| 1 |\n\n: T {#tab:${k}}\n\n$$ x $$ {#eq:${k}}\n\n`;
  const refs = (set) => render(`# N\n\n${part("a")}${part("b")}See @lem:a, @lem:b, @tab:a, @tab:b, @eq:a, @eq:b.\n`, "", { set }).html.match(/<p>See (.*?)<\/p>/)[1].replace(/<[^>]+>/g, "");
  assert.equal(refs([]), "Lemma 1, Lemma 2, Table 1, Table 2, Equation (1), Equation (2).");
  assert.equal(refs(["numbering.sections=true"]), "Lemma 1.1, Lemma 2.1, Table 1.1, Table 2.1, Equation (1.1), Equation (2.1).");
});

const contents = (html) => [...html.match(/<nav class="toc"[^]*?<\/nav>/)[0].matchAll(/<li[^>]*><a href="([^"]*)">(.*?)<\/a><\/li>/g)].map((m) => [m[1], m[2]]);

test("toc: an entry has no comments, their marks or links; the heading keeps them", () => {
  const { html } = render("# T\n\n## One{>>see [b](b.md) for more<<}\n\n## Two [b](b.md) end\n", "", { set: ["toc=true"] });
  assert.deepEqual(contents(html), [["#one", "One"], ["#two-b-end", "Two b end"]]);
  assert.match(html, /<h2 id="one">One<mark class="cm cm-point" data-t="0"><\/mark><span class="cm-thread" data-t="0"><span class="cm-c">see <a href="b.md">b<\/a> for more<\/span><\/span><\/h2>\n<div class="cm-below">/);
  assert.match(html, /<h2 id="two-b-end">Two <a href="b.md">b<\/a> end<\/h2>/);
});

test("toc: on the page it folds, with a dash for each entry in the order of the list; the stored choice is read before the page draws", () => {
  const { html } = render("# T\n\n## One\n\n### Sub\n\n## Two\n", "", { set: ["toc=true"] });
  const levels = (re) => [...html.match(re)[0].matchAll(/<(?:i|li) class="(toc-l\d)"/g)].map((m) => m[1]);
  assert.deepEqual(levels(/<button class="toc-show"[^]*?<\/button>/), ["toc-l0", "toc-l1", "toc-l0"]);
  assert.deepEqual(levels(/<div class="toc-box">[^]*?<\/div>\n<\/nav>/), ["toc-l0", "toc-l1", "toc-l0"]);
  assert.match(html, /style="--n:3"/);
  assert.ok(html.indexOf('getItem("mdplus-toc")') < html.indexOf("</head>"));
  const panel = render("# T\n\n## One\n", "", { set: ["toc=true"], nonce: "n" }).html;
  assert.match(panel, /<script nonce="n">try\{var c=localStorage.getItem\("mdplus-toc"\)/);
  assert.doesNotMatch(render("# T\n\n## One\n", "").html, /<nav class="toc"|getItem\("mdplus-toc"\)/);
});

test("page: the style key changes with the root's classes, which a swap of the content leaves as they are", () => {
  const key = (src) => render(src, "", { set: ["toc=true"] }).styleKey;
  assert.notEqual(key("Text.\n"), key("## A\n"), "a ToC appears");
  assert.notEqual(key("{==a==} b\n"), key("{==a==}{>>c<<} b\n"), "a first comment beside a highlight");
  assert.equal(key("## A\n"), key("## A\n\n## B\n\nText.\n"));
});

test("toc: from the keyboard the list opens with the focus; Esc closes it and gives the focus back; holding t changes it once", () => {
  const script = fs.readFileSync(path.join(import.meta.dirname, "../assets/page.js"), "utf8");
  const on = {}, open = new Set(), dataset = {}, stored = {};
  const el = (inToc, own = {}) => ({ closest: (s) => s === ".toc" && inToc ? {} : null, matches: () => true, contains: (x) => x === entry, focus() { document.activeElement = this; }, setAttribute(k, v) { this[k] = v; }, ...own });
  const show = el(true), entry = el(true), text = el(false), box = el(true), keep = el(true);
  const document = {
    activeElement: null, addEventListener: (type, f) => { (on[type] ??= []).push(f); }, querySelectorAll: () => [],
    querySelector: (s) => ({ ".toc": box, ".toc-box": box, ".toc-show": show, ".toc-keep": keep })[s],
    documentElement: { dataset, classList: { contains: (c) => open.has(c), toggle: (c, v) => { if (v) open.add(c); else open.delete(c); } } },
  };
  vm.runInNewContext(script, {
    window: {}, document, location: { hash: "" }, scrollY: 0, addEventListener() {}, dispatchEvent() {}, Event, matchMedia: () => ({ matches: false }), MutationObserver: class { observe() {} },
    getComputedStyle: (e) => ({ position: "fixed", display: e === show && dataset.toc === "open" ? "none" : "flex" }),   // a rail, unless the sidebar is kept
    localStorage: { setItem: (k, v) => { stored[k] = v; }, removeItem: (k) => { delete stored[k]; }, getItem: () => null },
  });
  const fire = (type, e) => on[type].forEach((f) => f(e)), key = (k, own) => fire("keydown", { key: k, target: text, ...own });
  const focus = (e) => { document.activeElement = e; fire("focusin", { target: e }); };
  const state = () => [open.has("toc-open"), show["aria-expanded"]];
  focus(show); assert.deepEqual(state(), [true, true]);
  focus(entry); key("Escape");
  assert.deepEqual(state(), [false, false]);
  assert.equal(document.activeElement, show);
  focus(entry); focus(text); assert.deepEqual(state(), [false, false], "the focus left the list");
  key("t"); assert.equal(dataset.toc, "open"); assert.deepEqual(stored, { "mdplus-toc": "open" });
  key("t", { repeat: true }); assert.equal(dataset.toc, "open");
  key("t"); assert.equal(dataset.toc, undefined); assert.deepEqual(stored, {});
});

test("toc: highlights and suggestions read as written; formatting stays; no anchors of references, raw HTML or footnotes", () => {
  const entries = (src) => contents(render(src, "", { set: ["toc=true"] }).html).map((e) => e[1]);
  assert.deepEqual(entries("# T\n\n## A {==*high*==}{>>c {++d++} f<<} z\n\n## A {~~old~>new~~} z\n\n## A{++ plus++} z\n\n## A {--minus--}{>>why<<} z\n"),
    ["A <em>high</em> z", "A old z", "A z", "A minus z"]);
  assert.deepEqual(entries("# T\n\n## By @thm:a, <a href='x>y'>raw</a>, https://x.org[^1]\n\n[^1]: f\n\n::: theorem {#thm:a}\nx\n:::\n"),
    ["By Theorem 1, raw, https://x.org"]);
});

test("refs: an unnumbered section's or block's title in a reference has no comments or links of its own", () => {
  const { html } = render("# T\n\nSee @sec:one and @thm:m.\n\n## One [b](b.md) {>>see [b](b.md)<<} {#sec:one}\n\n::: theorem* {==Main==}{>>why<<} [k](k.md) {#thm:m}\nx\n:::\n", "", {});
  assert.match(html, /<p>See <a class="ref" href="#sec:one">One b<\/a> and <a class="ref" href="#thm:m"[^>]*>Theorem \(Main k\)<\/a>\.<\/p>/);
});

test("page: <title> has the title as written, without comments", () => {
  const { html } = render("# On $x$ {~~old~>new~~} [b](b.md){>>a note<<}\n", "", {});
  assert.match(html, /<title>On x old b<\/title>/);
  assert.match(html, /<h1 class="title">.*<span class="cm-thread".*a note/);
});

test("references: a title that refers back to itself is drawn once, with a warning", () => {
  const show = (src, set = []) => {
    const r = render(src, "", { set });
    const text = r.html.match(/<main>([\s\S]*?)<\/main>/)[1].replace(/<[^>]+>/g, "").replace(/[ \t]+/g, " ").trim().split(/\s*\n\s*/);
    return { text, warned: r.diags.map((d) => [d.level, d.line, /@(\S+)/.exec(d.message)[1]]) };
  };
  const one = "# T\n\n## One @sec:one {#sec:one}\n";
  assert.deepEqual(show(one), { text: ["One One Section"], warned: [["warning", 3, "sec:one"]] });
  assert.deepEqual(show(one, ["numbering.sections=true"]), { text: ["1One Section 1"], warned: [] }, "a number ends the loop");
  assert.deepEqual(show("# T\n\n## One @sec:two {#sec:one}\n\n## Two @sec:one {#sec:two}\n\nSee @sec:one.\n"), {
    text: ["One Two One Section", "Two One Two Section", "See One Two Section."],
    warned: [["warning", 3, "sec:one"], ["warning", 5, "sec:two"]],
  });
  const thm = (id, title) => `::: theorem* {#thm:${id}} ${title}\nx\n:::\n\n`;
  for (const set of [[], ["numbering.sections=true"]])
    assert.deepEqual(show(thm("a", "A @thm:a"), set), { text: ["Theorem (A Theorem (A Theorem)). x"], warned: [["warning", 1, "thm:a"]] });
  assert.deepEqual(show(thm("a", "A @thm:b") + thm("b", "B @thm:a")).text, ["Theorem (A Theorem (B Theorem (A Theorem))). x", "Theorem (B Theorem (A Theorem (B Theorem))). x"]);
  assert.deepEqual(show("# T\n\n## One @thm:a {#sec:one}\n\n" + thm("a", "A @sec:one")).text, ["One Theorem (A One Theorem)", "Theorem (A One Theorem (A Section)). x"]);
  // Titles that refer to others without a loop are drawn in full, as often as they are used.
  assert.deepEqual(show("# T\n\n## One {#sec:one}\n\n## Two @sec:one {#sec:two}\n\nSee @sec:two and @sec:two.\n"), { text: ["One", "Two One", "See Two One and Two One."], warned: [] });
});

test("page: it prints in light, then goes back to the theme it had", () => {
  const script = fs.readFileSync(path.join(import.meta.dirname, "../assets/page.js"), "utf8");
  for (const theme of ["dark", "light", undefined]) {
    const on = {}, dataset = theme ? { theme } : {}, listen = (type, f) => { on[type] = f; };
    vm.runInNewContext(script, {
      window: {}, location: { hash: "" }, addEventListener: listen, matchMedia: () => ({ matches: true }), MutationObserver: class { observe() {} },
      document: { documentElement: { dataset }, addEventListener() {}, querySelectorAll: () => [] },
    });
    on.beforeprint();
    on.beforeprint();   // twice without an afterprint between: the reader's theme is still known
    assert.equal(dataset.theme, "light");
    on.afterprint();
    assert.deepEqual(dataset, theme ? { theme } : {});
  }
});

test("comments: a long thread starts folded only where it would push the next card away from its text", () => {
  const script = fs.readFileSync(path.join(import.meta.dirname, "../assets/comments-hover.js"), "utf8");
  const crowded = vm.runInNewContext(`(${/function crowded\([^]*?\n  \}\n/.exec(script)[0]})`);
  const card = (top, open, long = open > 144, below = false) => ({ top, open, long, below });
  const folds = (...cards) => [...crowded(cards, 28, 8, 20)];
  assert.deepEqual(folds(card(0, 400), card(100, 60)), [true, false], "in the way");
  assert.deepEqual(folds(card(0, 400), card(500, 60)), [false, false], "room enough");
  assert.deepEqual(folds(card(0, 400), card(390, 60)), [false, false], "the next moves by less than a line");
  assert.deepEqual(folds(card(0, 100), card(20, 60)), [false, false], "short cards never fold");
  assert.deepEqual(folds(card(0, 400)), [false], "nothing after it");
  // A card pushed down takes its room from where it is, not from where its text is.
  assert.deepEqual(folds(card(0, 140), card(10, 300), card(400, 60)), [false, true, false]);
  assert.deepEqual(folds(card(0, 300), card(10, 300), card(400, 60)), [true, false, false], "the first one's fold leaves room for the second");
  assert.deepEqual(folds(card(0, 400, true, true), card(900, 60, false, true)), [true, false], "narrow pages: every long one");
});

test("comments: an open long thread shows its first comment and its last turn", () => {
  const script = fs.readFileSync(path.join(import.meta.dirname, "../assets/comments-hover.js"), "utf8");
  const hides = vm.runInNewContext(`(${/function hides\([^]*?\n  \}\n/.exec(script)[0]})`);
  const shown = (by, kept) => { const h = hides([...by], kept); return by[0] + (h ? `(${h})` : "") + by.slice(h + 1); };
  assert.equal(shown("ABABAABBB"), "A(3)AABBB", "a turn may span several comments");
  assert.equal(shown("ABABABA"), "A(4)BA");
  assert.equal(shown("ABCABC"), "A(3)BC", "three authors: the last and the one before");
  assert.equal(shown("ABABB"), "ABABB", "a row for a single comment saves nothing");
  assert.equal(shown("ABBBB"), "ABBBB", "one turn is all there is");
  for (const by of ["", "A", "AAAAA"]) assert.equal(hides([...by]), 0);
  // While a draft is open, what was in view stays as comments arrive.
  assert.equal(shown("ABABABAB", 5), "A(4)BAB");
  assert.equal(shown("ABABABAB", 1), "ABABABAB");
});

test("comments: threads set by hand stay so on a page drawn anew, where their numbers may have changed", () => {
  const script = fs.readFileSync(path.join(import.meta.dirname, "../assets/comments-hover.js"), "utf8");
  const follow = vm.runInNewContext(`(${/function follow\([^]*?\n  \}\n/.exec(script)[0]})`);
  const now = (...ts) => ts.map(([said, on], i) => ({ t: String(i), said, on }));
  const states = (was, ...ts) => Object.fromEntries(Object.entries(follow(was, now(...ts))).map(([t, s]) => [t, s.open]));
  const was = { 0: { open: false, said: "Why?", on: "a" }, 2: { open: true, said: "Sure?", on: "c" } };
  assert.deepEqual(states(was, ["Why?", "a"], ["New", "b"], ["Sure?", "c"]), { 0: false, 2: true }, "nothing moved");
  assert.deepEqual(states(was, ["New", "x"], ["Why?", "a"], ["Old", "b"], ["Sure?", "c"]), { 1: false, 3: true }, "a thread before them");
  assert.deepEqual(states(was, ["Old", "b"], ["Sure?", "c"]), { 1: true }, "the first is resolved: its state goes to no other");
  assert.deepEqual(states(was, ["Why?", "a changed"], ["Old", "b"], ["Sure indeed?", "c"]), { 0: false, 2: true }, "its text or its first comment edited");
  const whole = follow({ 0: { ...was[0], open: true, all: true, kept: 3 } }, now(["New", "x"], ["Why?", "a"]));
  assert.deepEqual({ ...whole[1] }, { open: true, all: true, kept: 3, said: "Why?", on: "a" }, "with its earlier comments");
  // Two that read the same keep their own.
  const twins = { 0: { open: false, said: "Typo", on: "a" }, 1: { open: true, said: "Typo", on: "a" } };
  assert.deepEqual(states(twins, ["Typo", "a"], ["Typo", "a"]), { 0: false, 1: true });
});

test("comments: a step goes to the next or previous thread, from the pinned one or from where the reader is", () => {
  const script = fs.readFileSync(path.join(import.meta.dirname, "../assets/comments-hover.js"), "utf8");
  const next = vm.runInNewContext(`(${/function next\([^]*?\n  \}\n/.exec(script)[0]})`);
  const tops = [-300, -20, 150, 150, 900];
  assert.equal(next(1, 1, tops), 2);
  assert.equal(next(-1, 1, tops), 0);
  assert.equal(next(1, 2, tops), 3, "threads on one block, one by one");
  assert.deepEqual([next(1, 4, tops), next(-1, 0, tops)], [0, 4], "the last is followed by the first");
  // None pinned: the first whose text starts in view or below, or the last above.
  assert.deepEqual([next(1, -1, tops), next(-1, -1, tops)], [2, 1]);
  assert.deepEqual([next(1, -1, [-9, -5]), next(-1, -1, [5, 9])], [0, 1], "nothing on that side: from the other end");
  // The pinned one was resolved: the next has taken its place.
  assert.deepEqual([next(1, 2, tops, true), next(-1, 2, tops, true)], [2, 1]);
  assert.deepEqual([next(1, 5, tops, true), next(-1, 5, tops, true)], [0, 4], "it was the last");
});

test("comments: a draft that closes, or gives way to the next, has the threads fold again before the next opens", () => {
  const read = (f) => fs.readFileSync(path.join(import.meta.dirname, "../assets", f), "utf8"), src = read("comments.js");
  const [next] = /function nextPop\(busy\) \{[^]*?\n  \}\n/.exec(src), [close] = /function closePop\(\) \{.*\n/.exec(src);
  const log = [], card = (name) => ({ classList: { add: (c) => log.push(`${name} +${c}`), remove: (c) => log.push(`${name} -${c}`) } });
  const { nextPop, closePop } = vm.runInNewContext(`var pop = { remove() {} }, popOf = {}; ${next} ${close} ({ nextPop, closePop })`, {
    window: {}, document: { querySelectorAll: (q) => (q === ".cm-busy" ? [card("old")] : []) },
    Event: class { constructor(type) { this.type = type; } }, dispatchEvent: (e) => log.push(e.type),
  });
  closePop();
  assert.deepEqual(log.splice(0), ["old -cm-busy", "mdplus:draft"]);
  closePop();
  assert.deepEqual(log, [], "no draft open: nothing to do");
  nextPop([card("new")]);
  assert.deepEqual(log, ["new +cm-busy", "mdplus:draft"]);
  assert.match(src, /function compose\(rect, o, send\) \{\s+nextPop\(o\.busy \|\| \[\]\);[^]*?var place = function \(\) \{[^\n]*\n\s+var r = rect\(\);[^]*?\n    \};\n    place\(\);/, "its place is measured after the fold");
  assert.equal(src.match(/\brect\(\);/g).length, 1, "and only there");
  assert.match(read("comments-hover.js"), /addEventListener\("mdplus:draft", function \(\) \{[^]*?\n    fold\(\); slide\(\);\n  \}\);/);
});

test("tasks: a ::: block's title right after a bullet is no checkbox", () => {
  assert.doesNotMatch(render("- ::: theorem ([x] done)\n  Text.\n  :::\n", "", {}).html, /type="checkbox"/);
  assert.match(render("- [x] done\n", "", {}).html, /type="checkbox"/);
});
