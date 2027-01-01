// mdplus render | serve | check | comments | config | vscode

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { calls } from "./comments.js";
import { notesIn } from "./notes.js";
import { pluginsDir, rescan, scan, shortName, starterPackage } from "./plugins.js";
import { prepare, render } from "./render.js";
import { serve } from "./serve.js";
import { type Diag, assetDir } from "./types.js";
import { called, drawn } from "./wait.js";

declare const MDPLUS_VERSION: string;

const HELP = `mdplus ${MDPLUS_VERSION}: Markdown with math, callouts, theorems, references and citations → HTML

usage:
  mdplus render <note.md> [-o out.html | -o -]   write one self-contained HTML file
  mdplus serve <note.md | folder> [--port N]      live preview in the browser, updates on save;
                                                  select text there to comment (written to the note);
                                                  a folder opens at the list of its notes
  mdplus check <files or folders...>              report errors; exit 1 if any; writes nothing
  mdplus comments <files or folders...>           list the comment threads with their lines
  mdplus comments <files or folders...> --wait    wait until a comment starting with /agent calls,
                                                  then list the threads of its note
  mdplus config <note.md>                         show the settings for a note and their sources
  mdplus plugin add <name | folder>               install a plugin (graphviz, mermaid, csv, an npm
                                                  package, or a folder of your own)
  mdplus plugin list | remove <name>              the installed plugins; uninstall one
  mdplus plugin guide [name]                      how to write the blocks of each plugin, or of one
  mdplus vscode [--editor <command>]              install or update the VS Code extension

options:
  --config <file>     use this config instead of searching for one
  --set key=value     override a setting (YAML value, dotted key), repeatable
  --author <name>     serve: the name on comments made from the page (default: your user name)
  --lan               serve: also for other devices on your network, through a link with a key
  --new-key           serve --lan: replace the key; links and devices with the old one stop working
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

const getPath = (o: any, key: string) => key.split(".").reduce((v, k) => v?.[k], o);

async function main(argv: string[]): Promise<number> {
  const { values: o, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: {
      output: { type: "string", short: "o" }, config: { type: "string" }, set: { type: "string", multiple: true },
      port: { type: "string" }, author: { type: "string" }, editor: { type: "string" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" },
      lan: { type: "boolean" }, "new-key": { type: "boolean" }, wait: { type: "boolean" },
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
    for (const file of notesIn(files)) {
      const src = fs.readFileSync(file, "utf8");
      await prepare(src, file);
      const r = render(src, file, { ...opts, images: "check", fragment: false, measure: true });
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
    const waiting = (n: number) => console.error(`waiting for a comment that starts with /agent (${n} note${n === 1 ? "" : "s"})`);
    for (const note of o.wait ? await called(files, opts, waiting) : notesIn(files)) {
      const { file, r } = typeof note === "string" ? drawn(note, opts) : note;
      for (const t of r.threads) {
        // A suggestion says what it changes: replace "old" → "new", delete "old", insert "new".
        const what = t.sg ? (t.sg.kind === "sub" ? `replace ${q(t.sg.old)} → ${q(t.sg.new)}` : t.sg.kind === "del" ? `delete ${q(t.sg.old)}` : `insert ${q(t.sg.new)}`)
          : t.anchor ? JSON.stringify(t.anchor.replace(/\s+/g, " ")) : "(point)";
        const at = r.spliced.origin(t.line - 1) ?? { file, line: t.line - 1 };
        console.log(`${rel(at.file)}:${at.line + 1}: ${what}${calls(t) ? "  <- calls /agent" : ""}`);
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
  if (cmd === "plugin") return plugin(files);
  if (cmd === "serve") {
    if (o["new-key"] && !o.lan) throw new Error("--new-key goes with --lan");
    await serve(files[0] ?? ".", { ...opts, port: o.port ? +o.port : 4500, author: o.author, lan: o.lan, newKey: o["new-key"] });
    return -1;
  }
  throw new Error(`unknown command "${cmd}"`);
}

// mdplus plugin add | list | guide | remove. Adding and removing run npm in the plugins folder (the only time mdplus uses it).
function plugin([sub, arg, ...rest]: string[]): number {
  const dir = pluginsDir();
  const npm = (...args: string[]) => {
    const r = spawnSync("npm", [...args, "--prefix", dir, "--no-audit", "--no-fund"], { stdio: "inherit", shell: process.platform === "win32" });
    if (r.error) throw new Error(`cannot run npm, which installs plugins (${r.error.message}); install Node.js with npm, or put npm on the PATH`);
    return r.status ?? 1;
  };
  type Installed = ReturnType<typeof scan>["all"][number];
  const describe = (p: Installed, version = "") =>
    `${p.name}${version && ` ${version}`}  ${p.langs.map((l) => "```" + l).join(" ")}${p.kind === "tab" ? "  (tables)" : ""}${p.problem ? `  problem: ${p.problem}` : ""}`;
  // A plugin's README is its guide, read from the installed package, so it is never out of date.
  const guide = (p: Installed) => {
    const { version } = JSON.parse(fs.readFileSync(path.join(p.dir, "package.json"), "utf8"));
    const readme = fs.readdirSync(p.dir).find((f) => /^readme(\.md)?$/i.test(f));
    return `=== ${describe(p, version)} ===\n\n${readme ? fs.readFileSync(path.join(p.dir, readme), "utf8").trim() : `(no README; its code is in ${p.dir})`}\n`;
  };
  if (sub === "guide" && arg && !rest.length) {
    const p = scan().all.find((q) => q.name === arg || q.pkg === arg);
    if (!p) throw new Error(`no installed plugin is called ${arg} (see mdplus plugin list)`);
    console.log(guide(p));
    return 0;
  }
  if ((sub === "list" || sub === "guide") && !arg) {
    const s = scan();
    for (const p of s.all) console.log(sub === "list" ? describe(p) : guide(p));
    for (const m of s.problems) console.log(`problem: ${m}`);
    if (!s.all.length && !s.problems.length) console.error(`no plugins installed (in ${rel(dir)}); add one with: mdplus plugin add graphviz`);
    return s.problems.length || s.all.some((p) => p.problem) ? 1 : 0;
  }
  if ((sub === "add" || sub === "remove") && arg && !rest.length) {
    fs.mkdirSync(dir, { recursive: true });
    const manifest = path.join(dir, "package.json");
    if (!fs.existsSync(manifest)) fs.writeFileSync(manifest, JSON.stringify({ private: true, description: "mdplus plugins (mdplus plugin add | list | remove)", dependencies: {} }, null, 2) + "\n");
    const before = new Set(scan().all.map((p) => p.pkg)), knew = new Set(scan().problems);
    if (sub === "remove") {
      // Among all that is installed, not only what loads as a plugin, so a broken one can go too.
      const installed = Object.keys(JSON.parse(fs.readFileSync(manifest, "utf8")).dependencies ?? {});
      const pkg = installed.find((q) => q === arg) ?? installed.find((q) => shortName(q) === arg);
      if (!pkg) throw new Error(`no installed plugin is called ${arg} (see mdplus plugin list)`);
      const code = npm("uninstall", pkg);
      rescan();
      if (!code) console.error(`removed ${shortName(pkg)}; running previews (mdplus serve, VS Code) keep it until they restart`);
      return code;
    }
    // A folder of your own (linked, so edits to it count), a starter plugin's name, or an npm package.
    // npm reads a bare a/b as the GitHub repository a/b, so that is taken as a folder and nothing else.
    const local = /^[./~]/.test(arg) || path.isAbsolute(arg) || /^[^@:/\\][^:/\\]*[/\\]/.test(arg);
    const spec = local ? path.resolve(arg.replace(/^~(?=\/)/, process.env.HOME ?? "~")) : starterPackage(arg) ?? arg;
    if (local && !fs.existsSync(path.join(spec, "package.json"))) throw new Error(`${arg} is not a plugin folder: it has no package.json`);
    const code = npm("install", "--save", spec);
    rescan();
    if (code) return code;
    const added = scan().all.filter((p) => !before.has(p.pkg));
    for (const p of added) console.error(`added ${describe(p)}`);
    const broken = scan().problems.filter((m) => !knew.has(m));
    for (const m of broken) console.error(`problem: ${m}`);
    if (added.length) console.error("running previews (mdplus serve, VS Code) use it once they restart");
    return broken.length || added.some((p) => p.problem) ? 1 : 0;
  }
  throw new Error("usage: mdplus plugin add <name | folder> | plugin list | plugin guide [name] | plugin remove <name>");
}

main(process.argv.slice(2)).then(
  (code) => { if (code >= 0) process.exitCode = code; },
  (e) => { console.error(`mdplus: ${e.message}`); process.exitCode = 2; },
);
