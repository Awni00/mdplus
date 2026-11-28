// Keeps notes.qmd in step with notes.md for the side-by-side with Quarto: on every change of the
// mdplus note it writes the same note in Quarto syntax. Only what the demo note uses is translated.
//   node to-quarto.mjs <demo folder>
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(process.argv[2] ?? ".");
const src = path.join(dir, "notes.md"), out = path.join(dir, "notes.qmd");

// The project macros the note uses, as MathJax definitions (Quarto's default math renderer).
const MACROS = String.raw`\newcommand{\Prob}[1]{\mathbb{P}\left[#1\right]}
\newcommand{\Expect}[1]{\mathbb{E}\left[#1\right]}
\newcommand{\abs}[1]{\left|#1\right|}
\newcommand{\Var}{\operatorname{Var}}
\newcommand{\simplex}{\Delta}
\newcommand{\calX}{\mathcal{X}}`;

export function toQuarto(md) {
  let fm = "", body = md;
  const m = md.match(/^---\n([\s\S]*?)\n---\n/);
  if (m) { fm = m[1]; body = md.slice(m[0].length); }
  const lines = body.split("\n"), outLines = [];
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i];
    // ::: theorem (Name) {#thm:x}  ->  ::: {#thm-x}  +  ## Name
    const thm = l.match(/^::: *(theorem|lemma|proposition|corollary|definition)\b *(?:\(([^)]*)\))? *(?:\{#(\w+):([\w-]+)\})?\s*$/);
    if (thm) {
      const [, kind, name, pre, id] = thm;
      outLines.push(id ? `::: {#${{ theorem: "thm", lemma: "lem", proposition: "prp", corollary: "cor", definition: "def" }[kind] ?? pre}-${id}}` : `::: {.${kind}}`);
      if (name) outLines.push(`## ${name}`);
      continue;
    }
    if (/^::: *proof\s*$/.test(l)) { outLines.push("::: {.proof}"); continue; }
    // > [!tip] Title / > text  ->  ::: {.callout-tip} / ## Title / text / :::
    const co = l.match(/^> *\[!(\w+)\][+-]? *(.*)$/);
    if (co) {
      outLines.push(`::: {.callout-${co[1].toLowerCase()}}`);
      if (co[2]) outLines.push(`## ${co[2]}`);
      while (i + 1 < lines.length && /^>/.test(lines[i + 1])) outLines.push(lines[++i].replace(/^> ?/, ""));
      outLines.push(":::");
      continue;
    }
    outLines.push(l);
  }
  body = outLines.join("\n")
    .replace(/\{#(sec|eq|thm|lem|fig|tab):([\w-]+)\}/g, (_, k, id) => `{#${k === "tab" ? "tbl" : k}-${id}}`)
    .replace(/(-?@)(sec|eq|thm|lem|fig|tab):([\w-]+)/g, (_, at, k, id) => `${at}${k === "tab" ? "tbl" : k}-${id}`);
  const head = `---\n${fm}${fm ? "\n" : ""}format: html\ntoc: true\nnumber-sections: true\nbibliography: tex/refs.bib\n---\n\n::: {.hidden}\n$$\n${MACROS}\n$$\n:::\n\n`;
  return head + body;
}

function sync() {
  try {
    const q = toQuarto(fs.readFileSync(src, "utf8"));
    if (!fs.existsSync(out) || fs.readFileSync(out, "utf8") !== q) fs.writeFileSync(out, q);
  } catch {}
}

if (import.meta.url === `file://${process.argv[1]}`) {
  sync();
  let t = null;
  fs.watch(dir, (_e, f) => { if (f === "notes.md") { clearTimeout(t); t = setTimeout(sync, 5); } });
  console.log(`to-quarto: ${src} -> ${out}`);
}
