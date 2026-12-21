// mdplus render | serve | check | comments | config | vscode

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { splice } from "./include.js";
import { prepare, render } from "./render.js";
import { serve } from "./serve.js";
import { type Diag, assetDir } from "./types.js";

declare const MDPLUS_VERSION: string;

const HELP = `mdplus ${MDPLUS_VERSION}: Markdown with math, callouts, theorems, references and citations → HTML

usage:
  mdplus render <note.md> [-o out.html | -o -]   write one self-contained HTML file
  mdplus serve <note.md | folder> [--port N]      live preview in the browser, updates on save;
                                                  select text there to comment (written to the note)
  mdplus check <files or folders...>              report errors; exit 1 if any; writes nothing
  mdplus comments <files or folders...>           list the comment threads with their lines
  mdplus config <note.md>                         show the settings for a note and their sources
  mdplus vscode [--editor <command>]              install or update the VS Code extension

options:
  --config <file>     use this config instead of searching for one
  --set key=value     override a setting (YAML value, dotted key), repeatable
  --author <name>     serve: the name on comments made from the page (default: your user name)
  --editor <command>  vscode: the editor's command-line name (default: code; e.g. cursor, codium)
  -h, --help          -v, --version`;

// Paths near the current folder print relative, others absolute.
const rel = (p: string) => { if (!p) return "<stdin>"; const r = path.relative(process.cwd(), p); return !r ? p : r.startsWith("../../") ? p : r; };
function report(file: string, diags: Diag[]): number {
  let errors = 0;
  for (const d of diags) {
    if (d.level === "error") errors++;
    process.stderr.write(`${rel(d.file ?? file)}${d.line ? `:${d.line}` : ""}: ${d.level}: ${d.message}\n`);
  }
  return errors;
}

function mdFiles(target: string): string[] {
  const st = fs.statSync(target);
  if (!st.isDirectory()) return [target];
  return fs.readdirSync(target, { withFileTypes: true })
    .filter((e) => !e.name.startsWith(".") && e.name !== "node_modules")
    .flatMap((e) => (e.isDirectory() ? mdFiles(path.join(target, e.name)) : /\.(md|markdown)$/i.test(e.name) ? [path.join(target, e.name)] : []));
}

// The notes among the files and folders given: a file that another one includes is checked and
// listed as part of that note, not on its own (unless it includes that one too: a cycle).
function notes(targets: string[]): string[] {
  const all = [...new Set(targets.flatMap(mdFiles).map((f) => path.resolve(f)))], inc = new Map<string, Set<string>>();
  for (const f of all) {
    const src = fs.readFileSync(f, "utf8");
    inc.set(f, new Set(src.includes("{.include}") ? splice(src, f).files.slice(1) : []));
  }
  return all.filter((f) => !all.some((g) => g !== f && inc.get(g)!.has(f) && !inc.get(f)!.has(g)));
}

const getPath = (o: any, key: string) => key.split(".").reduce((v, k) => v?.[k], o);

async function main(argv: string[]): Promise<number> {
  const { values: o, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: {
      output: { type: "string", short: "o" }, config: { type: "string" }, set: { type: "string", multiple: true },
      port: { type: "string" }, author: { type: "string" }, editor: { type: "string" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" },
    },
  });
  const [cmd, ...files] = positionals;
  if (o.version) { console.log(MDPLUS_VERSION); return 0; }
  if (o.help || !cmd) { console.log(HELP); return cmd || o.help ? 0 : 2; }
  const opts = { config: o.config, set: o.set };

  if (cmd === "render") {
    if (files.length !== 1) throw new Error("render takes one note");
    const t0 = performance.now();
    const file = path.resolve(files[0]), src = fs.readFileSync(file, "utf8");
    await prepare(src, file);
    const r = render(src, file, opts);
    const out = o.output ?? file.replace(/\.(md|markdown|txt)$/i, "") + ".html";
    if (out === "-") process.stdout.write(r.html);
    else {
      fs.writeFileSync(out, r.html);
      console.error(`wrote ${rel(path.resolve(out))} (${Math.round(r.html.length / 1024)} KB, ${Math.round(performance.now() - t0)} ms)`);
    }
    return report(file, r.diags) ? 1 : 0;
  }
  if (cmd === "check") {
    if (!files.length) throw new Error("check needs files or folders");
    let errors = 0, warnings = 0, n = 0;
    for (const file of notes(files)) {
      const src = fs.readFileSync(file, "utf8");
      await prepare(src, file);
      const r = render(src, file, { ...opts, images: "check", fragment: false });
      errors += report(file, r.diags);
      warnings += r.diags.filter((d) => d.level === "warning").length;
      n++;
    }
    console.error(`${n} file${n === 1 ? "" : "s"} checked: ${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}`);
    return errors ? 1 : 0;
  }
  if (cmd === "comments") {
    if (!files.length) throw new Error("comments needs files or folders");
    let threads = 0, comments = 0, suggestions = 0;
    // Quoted as in the source (not JSON: "$\\eta$" would not be found there).
    const q = (s: string) => `"${s.replace(/\s+/g, " ")}"`;
    for (const file of notes(files)) {
      // Listed even where the settings hide them from the page.
      const r = render(fs.readFileSync(file, "utf8"), file, { ...opts, set: [...(opts.set ?? []), "comments=show"], images: "check", fragment: true });
      for (const t of r.threads) {
        // A suggestion says what it changes: replace "old" → "new", delete "old", insert "new".
        const what = t.sg ? (t.sg.kind === "sub" ? `replace ${q(t.sg.old)} → ${q(t.sg.new)}` : t.sg.kind === "del" ? `delete ${q(t.sg.old)}` : `insert ${q(t.sg.new)}`)
          : t.anchor ? JSON.stringify(t.anchor.replace(/\s+/g, " ")) : "(point)";
        const at = r.spliced.origin(t.line - 1) ?? { file, line: t.line - 1 };
        console.log(`${rel(at.file)}:${at.line + 1}: ${what}`);
        // An empty signed comment shows just the name; an empty unsigned one (a reply to an unsigned
        // suggestion starts with it), nothing.
        const cs = t.comments.filter((c) => c.by || c.text);
        for (const c of cs) console.log(`  ${c.by ? `@${c.by}${c.text ? ": " : ""}` : ""}${c.text}`);
        threads++; comments += cs.length; if (t.sg) suggestions++;
      }
    }
    console.error(`${threads} thread${threads === 1 ? "" : "s"}${suggestions ? ` (${suggestions} suggestion${suggestions === 1 ? "" : "s"})` : ""}, ${comments} comment${comments === 1 ? "" : "s"}`);
    return 0;
  }
  if (cmd === "config") {
    if (files.length !== 1) throw new Error("config takes one note");
    const file = path.resolve(files[0]);
    const r = render(fs.readFileSync(file, "utf8"), file, { ...opts, images: "check" });
    console.log(`config file: ${r.config ? rel(r.config) : "none (built-in defaults)"}`);
    const keys = [...r.sources.keys()];
    const width = Math.max(...keys.map((k) => k.length));
    for (const k of keys) console.log(`${k.padEnd(width)}  ${JSON.stringify(getPath(r.settings, k))}  (${r.sources.get(k) === "default" ? "default" : rel(r.sources.get(k)!) || r.sources.get(k)})`);
    return report(file, r.diags.filter((d) => !d.line)) ? 1 : 0;
  }
  if (cmd === "vscode") {
    // The extension ships with the package, so it always matches this version of mdplus; the
    // editor's own command-line tool installs it (the one place mdplus starts another program).
    const vsix = path.join(assetDir(), "..", "mdplus.vsix"), editor = o.editor ?? "code";
    if (!fs.existsSync(vsix)) throw new Error("the extension package is missing; in a clone, build it with: npm run vsix");
    const run = (args: string[], stdio: "inherit" | "ignore") => spawnSync(editor, args, { stdio, shell: process.platform === "win32" });
    const r = run(["--install-extension", vsix, "--force"], "inherit");
    if (r.error) {
      console.error(`mdplus: cannot run "${editor}". Name your editor's command with --editor (code, cursor, codium, ...),\nor install by hand: in the editor, run "Extensions: Install from VSIX..." and choose\n  ${vsix}`);
      return 1;
    }
    if (r.status === 0) run(["--uninstall-extension", "local.mdplus-preview"], "ignore");   // its id before it had a publisher
    return r.status ?? 1;
  }
  if (cmd === "serve") {
    await serve(files[0] ?? ".", { ...opts, port: o.port ? +o.port : 4500, author: o.author });
    return -1;
  }
  throw new Error(`unknown command "${cmd}"`);
}

main(process.argv.slice(2)).then(
  (code) => { if (code >= 0) process.exitCode = code; },
  (e) => { console.error(`mdplus: ${e.message}`); process.exitCode = 2; },
);
