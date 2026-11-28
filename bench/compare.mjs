#!/usr/bin/env node
// Speed comparison of mdplus with other Markdown + math renderers (see docs/benchmarks.md).
//
// usage: node bench/compare.mjs [--runs N] [--tools mdplus,quarto,pandoc] [--sizes short,typical,long]
//                               [--no-live] [--force] [--json file]
//        node bench/compare.mjs --write-notes <dir>    (only write the generated test notes, for inspection)
//
// Every run works in a fresh folder under the OS temp folder, which is removed at the end.
// Measures, per note size and tool: cold one-shot render time (fresh process, fresh folder),
// live update time (file save → updated page available from the preview server), output size,
// and the files a render leaves next to the note. Prints Markdown tables.

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const cli = path.join(root, "dist/cli.js");
const fixtures = path.join(root, "test/fixtures");

// ---------- arguments ----------
const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); return i < 0 ? dflt : argv[i + 1]; };
const RUNS = +opt("--runs", 7);
const TOOLS = opt("--tools", "mdplus,pandoc,quarto").split(",");
const SIZES = opt("--sizes", "short,typical,long").split(",");
const LIVE = !argv.includes("--no-live");
const FORCE = argv.includes("--force");
const JSON_OUT = opt("--json", null);

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();

// ---------- test notes ----------
// One content spec, written in mdplus syntax (.md, also fed to pandoc) and in Quarto
// syntax (.qmd). Standard LaTeX only, so every tool can typeset the math. Each section mirrors one
// section of test/fixtures/typical/typical.md (theorem, proof, lemma, callout, table, list, code).
const SECTIONS = { short: 1, typical: 6, long: 60 };

function section(k, q) {
  const id = (kind, name) => (q ? `${kind}-${name}` : `${kind}:${name}`);
  const thm = q ? `::: {#${id("thm", `t${k}`)}}\n## Result ${k}\n` : `::: theorem (Result ${k}) {#${id("thm", `t${k}`)}}\n`;
  const proof = q ? "::: {.proof}" : "::: proof";
  const lemma = q ? `::: {#${id("lem", `l${k}`)}}` : `::: lemma {#${id("lem", `l${k}`)}}`;
  const callout = q
    ? `::: {.callout-note}\nThe constant $c = \\exp(-H_{\\alpha}(P))$ depends on $\\alpha$ and $n$.\n:::`
    : `> [!note]\n> The constant $c = \\exp(-H_{\\alpha}(P))$ depends on $\\alpha$ and $n$.`;
  return `## Section ${k} {#${id("sec", `s${k}`)}}

We study the sample mean $\\bar X_n = \\frac{1}{n} \\sum_{i=1}^n X_i$ of $n$ samples from $P \\in \\Delta(\\mathcal{X})$, where $\\varepsilon \\in (0, 1)$.
By @${id("thm", `t${k}`)} and [@erm, Theorem ${k}], the rate is $O(\\log |\\mathcal{H}| / n)$; see also @pacbayes.

${thm}For every $\\theta \\in \\Theta$ and $t > 0$,
$$
\\Pr\\left[\\left|\\bar X_n - \\mathbb{E}[X]\\right| \\geq t\\right] \\leq \\frac{\\operatorname{Var}(X)}{n t^2} \\leq \\frac{\\|X\\|_{L^2(P)}^2}{n \\, t^2}.
$$ {#${id("eq", `e${k}`)}}
:::

${proof}
By @${id("eq", `e${k}`)}, $\\mathbb{E}_{x \\sim P}\\left[\\log \\frac{p(x)}{q(x)}\\right] = D(P \\| Q)$ and $|a - b| \\leq \\|a\\| + \\|b\\|$.
The inner product $\\langle u, v \\rangle = u^\\top v$ satisfies $|\\langle u, v \\rangle| \\leq \\|u\\| \\|v\\|$.
$$
\\begin{aligned}
\\operatorname{Var}(\\bar X_n) &= \\frac{1}{n^2} \\sum_{i=1}^{n} \\operatorname{Var}(X_i) \\\\
&= \\frac{\\operatorname{Var}(X)}{n} \\\\
&\\leq \\left(\\frac{1}{n} \\sum_{i} \\|X_i\\|_{L^2}\\right)^2.
\\end{aligned}
$$
The first step uses independence; the sets $\\{x \\mid x > 0\\}$ and $\\mathbb{R}$ and $\\mathcal{A} \\subseteq \\mathcal{X}$ are standard.
:::

${lemma}
If $X \\perp Y$ then $\\operatorname{Cov}(X, Y) = 0$, $\\Pr_{x \\sim P}[h(x) \\neq y] \\geq \\varepsilon$ for every $h$, and $\\operatorname{Var}(X) \\leq \\mathbb{E}[X^2]$.
:::

${callout}

| Quantity | Value | Bound |
|---|---:|---|
| $\\varepsilon$ | $0.1$ | $\\leq 1$ |
| $d$ | $10$ | $\\geq 1$ |
| $n$ | $1000$ | $\\geq \\log |\\mathcal{H}|$ |

: Parameters for section ${k} {#${id(q ? "tbl" : "tab", `t${k}`)}}

- The map $x \\mapsto A x$ is linear, and $A^{+}$ is its pseudo-inverse.
- The derivative $\\frac{\\partial f}{\\partial x}\\big|_{x = 0}$ vanishes, with $\\mathrm{d}x$ the Lebesgue measure.
- The ratio $\\frac{p(x)}{q(x)}$ is bounded by $e^{B}$.

\`\`\`python
def entropy(p):
    return -sum(x * math.log(x) for x in p if x > 0)
\`\`\`
`;
}

function note(size, q) {
  const fm = q
    ? `---\ntitle: A ${size} note\ntoc: true\nnumber-sections: true\nbibliography: refs.bib\nformat: html\n---\n\n`
    : `---\ntitle: A ${size} note\ntoc: true\nnumbering: { sections: true }\nbibliography: refs.bib\n---\n\n`;
  return fm + Array.from({ length: SECTIONS[size] }, (_, i) => section(i + 1, q)).join("\n");
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-bench-"));

if (opt("--write-notes", null)) {
  const dir = opt("--write-notes");
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(fixtures, "refs.bib"), path.join(dir, "refs.bib"));
  for (const s of Object.keys(SECTIONS)) for (const q of [false, true]) fs.writeFileSync(path.join(dir, `${s}.${q ? "qmd" : "md"}`), note(s, q));
  process.exit(0);
}

// ---------- tools ----------
// Each tool: the source file it reads, the command for a one-shot render, and (if it has one) a preview server.
const TOOL = {
  mdplus: { src: "note.md", out: "note.html", cmd: ["node", [cli, "render", "note.md", "-o", "note.html"]], version: () => `mdplus ${run("node", [cli, "--version"]).trim()}` },
  pandoc: { src: "note.md", out: "note.html", cmd: ["pandoc", ["-s", "--katex", "--citeproc", "--toc", "--number-sections", "note.md", "-o", "note.html"]], version: () => run("pandoc", ["--version"]).split("\n")[0] },
  quarto: { src: "note.qmd", out: "note.html", cmd: ["quarto", ["render", "note.qmd", "--to", "html"]], version: () => `quarto ${run("quarto", ["--version"]).trim()}` },
};
// Reference row: mdplus on the real typical note, with its project macros (.sty) and config.
const REAL = "typical (real)";

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 256e6 });
  if (r.error) throw r.error;
  return r.stdout + r.stderr;
}

let dirCount = 0;
function freshDir(size, tool) {
  const dir = path.join(tmp, `d${dirCount++}`);
  if (size === REAL) {
    // Same layout as test/fixtures: the note folder plus the shared .sty and .bib one level up.
    fs.mkdirSync(path.join(dir, "typical"), { recursive: true });
    for (const f of ["macros.sty", "lettermacros.sty", "refs.bib"]) fs.copyFileSync(path.join(fixtures, f), path.join(dir, f));
    for (const f of ["typical.md", "mdplus.yaml"]) fs.copyFileSync(path.join(fixtures, "typical", f), path.join(dir, "typical", f));
    return { dir: path.join(dir, "typical"), src: "typical.md", out: "typical.html" };
  }
  fs.mkdirSync(dir);
  fs.copyFileSync(path.join(fixtures, "refs.bib"), path.join(dir, "refs.bib"));
  fs.writeFileSync(path.join(dir, TOOL[tool].src), note(size, tool === "quarto"));
  return { dir, src: TOOL[tool].src, out: TOOL[tool].out };
}

function treeSize(p) {
  const st = fs.statSync(p);
  if (!st.isDirectory()) return { bytes: st.size, files: 1 };
  let bytes = 0, files = 0;
  for (const e of fs.readdirSync(p)) { const s = treeSize(path.join(p, e)); bytes += s.bytes; files += s.files; }
  return { bytes, files };
}

// ---------- cold render ----------
function cold(size, tool) {
  const times = [];
  let info;
  // One untimed warm-up run first, so every cell starts with the tool's files in the disk cache
  // ("cold" here means a fresh process and a fresh folder, not a cold disk).
  for (let i = -1; i < RUNS; i++) {
    const d = freshDir(size, tool);
    const before = new Set(fs.readdirSync(d.dir));
    const [cmd, args] = size === REAL ? ["node", [cli, "render", d.src, "-o", d.out]] : TOOL[tool].cmd;
    const t = now();
    const r = spawnSync(cmd, args, { cwd: d.dir, encoding: "utf8", maxBuffer: 256e6 });
    if (i >= 0) times.push(now() - t);
    if (r.error || !fs.existsSync(path.join(d.dir, d.out))) throw new Error(`${tool} ${size}: no output\n${r.stderr}`);
    if (i === 0) {
      const added = fs.readdirSync(d.dir).filter((f) => !before.has(f));
      const sizes = Object.fromEntries(added.map((f) => [f, treeSize(path.join(d.dir, f))]));
      const html = fs.readFileSync(path.join(d.dir, d.out), "utf8");
      info = {
        written: added.map((f) => (fs.statSync(path.join(d.dir, f)).isDirectory() ? `${f}/ (${sizes[f].files} files)` : f)),
        htmlBytes: sizes[d.out].bytes,
        totalBytes: Object.values(sizes).reduce((a, s) => a + s.bytes, 0),
        // Self-contained: no stylesheet or script loaded from the network or from a side folder.
        external: [...html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith("data:") && !u.startsWith("#")),
      };
    }
  }
  return { ms: median(times), min: Math.min(...times), max: Math.max(...times), ...info };
}

// ---------- live update ----------
// Start the preview server, wait until the page is served, then RUNS times: save the note with a
// new marker and time until the server delivers HTML containing the marker.
function get(url) {
  return new Promise((ok, fail) => {
    const req = http.get(url, { headers: { "cache-control": "no-cache" } }, (res) => { let b = ""; res.setEncoding("utf8"); res.on("data", (c) => (b += c)); res.on("end", () => ok({ status: res.statusCode, body: b })); });
    req.on("error", fail);
    req.setTimeout(30000, () => req.destroy(new Error("timeout")));
  });
}

function startServer(cmd, args, cwd, urlRe) {
  const p = spawn(cmd, args, { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  const url = new Promise((ok, fail) => {
    const onData = (c) => { log += String(c).replace(/\x1b\[[0-9;]*m/g, ""); const m = urlRe.exec(log); if (m) ok(m[1]); };
    p.stdout.on("data", onData); p.stderr.on("data", onData);
    p.on("exit", (code) => fail(new Error(`${cmd} exited with ${code}\n${log}`)));
    setTimeout(() => fail(new Error(`${cmd}: no URL after 120 s\n${log}`)), 120000).unref();
  });
  const stop = async () => { try { process.kill(-p.pid, "SIGTERM"); } catch {} await sleep(300); try { process.kill(-p.pid, "SIGKILL"); } catch {} };
  return { url, stop };
}

const port = (() => { let p = 48100; return () => p++; })();

async function liveMdplus(size) {
  const d = freshDir(size, "mdplus");
  const srv = startServer("node", [cli, "serve", d.src, "--port", String(port())], d.dir, /(http:\/\/127\.0\.0\.1:\d+\S*)/);
  try {
    const url = new URL(await srv.url);
    await get(url.href); // first render
    // Listen like the page does: updates are pushed on /__mdplus/events (only while a client listens).
    let onUpdate = () => {};
    const es = http.get(`${url.origin}/__mdplus/events?page=${encodeURIComponent(url.pathname)}`, (res) => {
      let buf = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { buf += c; let i; while ((i = buf.indexOf("\n\n")) >= 0) { const ev = buf.slice(0, i); buf = buf.slice(i + 2); if (ev.startsWith("event: update")) onUpdate(ev); } });
    });
    await sleep(300);
    const base = fs.readFileSync(path.join(d.dir, d.src), "utf8");
    const times = [];
    for (let i = 0; i < RUNS; i++) {
      const marker = `marker${Date.now()}x${i}`;
      const got = new Promise((ok) => { onUpdate = (ev) => ev.includes(marker) && ok(); });
      const t = now();
      fs.writeFileSync(path.join(d.dir, d.src), `${base}\n\nEdited: ${marker}\n`);
      const timer = setTimeout(() => { throw new Error("mdplus serve: no update after 30 s"); }, 30000);
      await got;
      clearTimeout(timer);
      times.push(now() - t);
      await sleep(300);
    }
    es.destroy();
    return { ms: median(times), min: Math.min(...times), max: Math.max(...times) };
  } finally { await srv.stop(); }
}

async function liveQuarto(size) {
  const d = freshDir(size, "quarto");
  const srv = startServer("quarto", ["preview", d.src, "--no-browser", "--port", String(port())], d.dir, /Browse at (http:\/\/\S+)/);
  try {
    const url = await srv.url;
    for (let t0 = now(); (await get(url).catch(() => ({ status: 0 }))).status !== 200; ) { if (now() - t0 > 60000) throw new Error("quarto preview: page not served"); await sleep(100); }
    await sleep(1000);
    const base = fs.readFileSync(path.join(d.dir, d.src), "utf8");
    const times = [];
    for (let i = 0; i < RUNS; i++) {
      const marker = `marker${Date.now()}x${i}`;
      const t = now();
      fs.writeFileSync(path.join(d.dir, d.src), `${base}\n\nEdited: ${marker}\n`);
      // Poll the served page every 10 ms until it contains the marker.
      for (;;) {
        const r = await get(url).catch(() => ({ body: "" }));
        if (r.body.includes(marker)) break;
        if (now() - t > 60000) throw new Error("quarto preview: no update after 60 s");
        await sleep(10);
      }
      times.push(now() - t);
      await sleep(1500); // let quarto settle (it reloads the browser after the render)
    }
    return { ms: median(times), min: Math.min(...times), max: Math.max(...times) };
  } finally { await srv.stop(); }
}

// ---------- environment ----------
function nodeBaseline() {
  return median(Array.from({ length: 9 }, () => { const t = now(); spawnSync(process.execPath, ["-e", "0"]); return now() - t; }));
}

async function main() {
  const load = os.loadavg();
  const base = nodeBaseline();
  const env = {
    date: new Date().toLocaleString("sv-SE").slice(0, 16),
    machine: `${os.cpus()[0].model}, ${os.cpus().length} cores, ${Math.round(os.totalmem() / 2 ** 30)} GB, ${os.type()} ${os.release()}`,
    node: process.version, load: load.map((x) => x.toFixed(2)).join(" "), nodeStartMs: +base.toFixed(1), runs: RUNS,
    versions: Object.fromEntries(TOOLS.map((t) => [t, TOOL[t].version()])),
  };
  console.error(`load ${env.load}; empty node process ${base.toFixed(0)} ms`);
  if ((load[0] > os.cpus().length / 2 || base > 100) && !FORCE) {
    console.error("machine busy (1-minute load above half the cores or empty node process over 100 ms): rerun later, or pass --force");
    process.exit(2);
  }

  const results = [];
  const rows = [...SIZES.flatMap((s) => TOOLS.map((t) => [s, t])), ...(TOOLS.includes("mdplus") ? [[REAL, "mdplus"]] : [])];
  for (const [size, tool] of rows) {
    console.error(`cold  ${size} / ${tool} …`);
    const c = cold(size, tool);
    let live = null;
    if (LIVE && (tool === "mdplus" || tool === "quarto")) {
      console.error(`live  ${size} / ${tool} …`);
      live = tool === "mdplus" ? await liveMdplus(size) : await liveQuarto(size);
    }
    results.push({ size, tool, cold: c, live });
  }
  env.loadAfter = os.loadavg().map((x) => x.toFixed(2)).join(" ");
  fs.rmSync(tmp, { recursive: true, force: true });

  // ---------- report ----------
  const ms = (x) => (x >= 1000 ? `${(x / 1000).toFixed(2)} s` : `${Math.round(x)} ms`);
  const kb = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(2)} MB` : `${Math.round(b / 1e3)} KB`);
  const lines = [];
  lines.push(`Date ${env.date}; ${env.machine}; Node ${env.node}; load before ${env.load}, after ${env.loadAfter}; empty node process ${env.nodeStartMs} ms; median of ${RUNS} runs.`, "");
  lines.push("Versions: " + Object.values(env.versions).join("; "), "");
  lines.push("| Note | Tool | Cold render | Live update | HTML | Total written | Files written next to the note | External resources |");
  lines.push("|---|---|---:|---:|---:|---:|---|---|");
  for (const r of results) {
    const ext = r.cold.external.length ? `${r.cold.external.length} (${[...new Set(r.cold.external.map((u) => (/^https?:/.test(u) ? new URL(u).host : u.split("/")[0] + "/")))].join(", ")})` : "none";
    lines.push(`| ${r.size} | ${r.tool} | ${ms(r.cold.ms)} | ${r.live ? ms(r.live.ms) : "–"} | ${kb(r.cold.htmlBytes)} | ${kb(r.cold.totalBytes)} | ${r.cold.written.join(", ")} | ${ext} |`);
  }
  console.log(lines.join("\n"));
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ env, results }, null, 2));
}

main().catch((e) => { fs.rmSync(tmp, { recursive: true, force: true }); console.error(e); process.exit(1); });
