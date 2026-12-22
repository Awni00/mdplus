// Bundles the CLI, the library entry, the lazy highlight.js chunk and the VS Code extension,
// and prepares KaTeX's CSS: fonts are split out into a table so a page embeds only the font
// families its math uses.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import * as esbuild from "esbuild";

const require = createRequire(import.meta.url);
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
const dist = "dist";
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

const esmBanner = [
  'import { createRequire as __mdpCR } from "node:module";',
  'import { fileURLToPath as __mdpFP } from "node:url";',
  "const require = __mdpCR(import.meta.url);",
  "globalThis.__mdplusDir ??= __mdpFP(new URL('.', import.meta.url));",
].join("\n");
const common = { bundle: true, platform: "node", target: "node20", legalComments: "none", minify: true, define: { MDPLUS_VERSION: JSON.stringify(pkg.version) } };

await Promise.all([
  esbuild.build({ ...common, entryPoints: ["src/cli.ts"], outfile: `${dist}/main.js`, format: "esm", banner: { js: esmBanner } }),
  esbuild.build({ ...common, entryPoints: ["src/index.ts"], outfile: `${dist}/index.js`, format: "esm", banner: { js: esmBanner } }),
  esbuild.build({ ...common, entryPoints: ["src/hljs.ts"], outfile: `${dist}/hljs.cjs`, format: "cjs", minify: true }),
]);
// The launcher turns on Node's compile cache (V8 bytecode in the system temp folder, never in
// the project) before loading the bundle, which cuts cold start.
fs.writeFileSync(`${dist}/cli.js`, `#!/usr/bin/env node
import module from "node:module";
try { module.enableCompileCache?.(); } catch {}
await import("./main.js");
`, { mode: 0o755 });

// KaTeX CSS without @font-face rules, and a table { family: [@font-face with data URI, ...] }
// plus { class: family } from the rules that pick a font family.
const kdir = path.dirname(require.resolve("katex/dist/katex.min.css"));
const kcss = fs.readFileSync(path.join(kdir, "katex.min.css"), "utf8");
const faces = {}, classes = {};
const stripped = kcss.replace(/@font-face\{([^}]*)\}/g, (_, body) => {
  const family = /font-family:\s*"?([\w-]+)/.exec(body)[1];
  const file = /url\(fonts\/([^)]+\.woff2)\)/.exec(body)[1];
  const b64 = fs.readFileSync(path.join(kdir, "fonts", file)).toString("base64");
  const rest = body.replace(/src:[^;}]*;?/, "");
  (faces[family] ??= []).push(`@font-face{${rest};src:url(data:font/woff2;base64,${b64}) format("woff2")}`);
  return "";
});
for (const m of stripped.matchAll(/([^{}]+)\{[^{}]*font-family:\s*"?(KaTeX_\w+)[^{}]*\}/g))
  for (const sel of m[1].split(",")) {
    const cls = /\.([\w-]+)(?:>span)?\s*$/.exec(sel.trim());
    if (cls && cls[1] !== "katex") classes[cls[1]] = m[2];
  }
fs.writeFileSync(`${dist}/katex.css`, stripped);
fs.writeFileSync(`${dist}/katex-fonts.json`, JSON.stringify({ faces, classes }));
for (const f of ["base.css", "comments.css", "comments.js", "comments-hover.js", "nav.css", "nav.js", "page.js", "reload.js", "tips.css", "tips.js"]) fs.copyFileSync(path.join("assets", f), path.join(dist, f));

// VS Code extension: CommonJS bundle plus the assets the preview loads.
if (fs.existsSync("vscode/src/extension.ts")) {
  const vd = "vscode/dist";
  fs.rmSync(vd, { recursive: true, force: true });
  fs.mkdirSync(path.join(vd, "fonts"), { recursive: true });
  await esbuild.build({ ...common, entryPoints: ["vscode/src/extension.ts"], outfile: `${vd}/extension.js`, format: "cjs", external: ["vscode"], banner: { js: "globalThis.__mdplusDir ??= __dirname;" } });
  fs.copyFileSync(path.join(kdir, "katex.min.css"), `${vd}/katex.min.css`);
  for (const f of fs.readdirSync(path.join(kdir, "fonts"))) if (f.endsWith(".woff2")) fs.copyFileSync(path.join(kdir, "fonts", f), path.join(vd, "fonts", f));
  for (const f of ["base.css", "vscode.css", "tips.css", "comments.css", "tips.js", "comments-hover.js", "vscode-toc.js", "page.js", "comments.js", "panel.js", "nav.css", "nav.js"]) fs.copyFileSync(path.join("assets", f), path.join(vd, f));
  // The extension's own preview panel renders whole pages, so it needs what the CLI needs.
  for (const f of ["katex.css", "katex-fonts.json", "hljs.cjs"]) fs.copyFileSync(path.join(dist, f), path.join(vd, f));
}
