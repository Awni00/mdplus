// Cold renders (fresh process) and warm redraws for notes using the starter plugins.
//   node bench/plugins.mjs <repo> <config folder with the plugins installed> <scratch folder>
// (install them with XDG_CONFIG_HOME=<config folder> mdplus plugin add ./plugins/graphviz, ...)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const [root, home, dir] = process.argv.slice(2);
const env = { ...process.env, XDG_CONFIG_HOME: home };
const notes = {
  none: "# Note\n\nText with $x^2$.\n",
  graphviz: "# Note\n\n```dot\ndigraph { rankdir=LR; a -> b -> c; a -> c }\n```\n\n: A graph {#fig:g}\n",
  mermaid: "# Note\n\n```mermaid\nflowchart LR\n  A --> B --> C\n  A --> C\n```\n\n: A flowchart {#fig:m}\n",
  csv: "# Note\n\n```csv\nopt,acc\nsgd,0.91\nadam,0.93\n```\n\n: Results {#tab:r}\n",
};
notes.all = Object.values(notes).slice(1).join("\n");
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
const out = {};
for (const [k, src] of Object.entries(notes)) {
  const f = path.join(dir, `${k}.md`); fs.writeFileSync(f, src);
  const run = () => { const t = performance.now(); execFileSync(process.execPath, [path.join(root, "dist/cli.js"), "render", f, "-o", f + ".html"], { env, stdio: "pipe" }); return performance.now() - t; };
  run();
  out[k] = { cold: Math.round(median(Array.from({ length: 7 }, run))), html: Math.round(fs.statSync(f + ".html").size / 1024) };
}
// Warm: one process; each diagram drawn anew (a new source each time, so the cache does not answer).
process.env.XDG_CONFIG_HOME = home;
const { prepare, render } = await import(path.join(root, "dist/index.js"));
for (const k of ["graphviz", "mermaid", "csv"]) {
  await prepare(notes[k], "");
  const times = Array.from({ length: 20 }, (_, i) => { const src = notes[k].replace(/(a -> c|A --> C|adam,0\.93)/, `$1\n${k === "csv" ? `x${i},${i}` : k === "mermaid" ? `  C --> D${i}` : `c -> d${i}`}`); const t = performance.now(); render(src, ""); return performance.now() - t; });
  out[k].warm = median(times).toFixed(1);
}
const t = performance.now(); execFileSync(process.execPath, ["-e", "0"]); out.node = Math.round(performance.now() - t);
console.log(JSON.stringify(out, null, 1));
