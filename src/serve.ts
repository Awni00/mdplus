// mdplus serve: renders in memory, watches every file a page depends on, and pushes the new
// content over Server-Sent Events; the page swaps it in place, keeping the scroll position.

import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { applyEdit, changeOf } from "./annotate.js";
import { type Spliced, splice } from "./include.js";
import { rootOf } from "./page.js";
import { loadPlugins } from "./plugins.js";
import { render } from "./render.js";
import { type Thread, assetDir, esc } from "./types.js";

// `src` is the note with its includes spliced in: what the page was drawn from.
interface Page { file: string; deps: Set<string>; html: string; styleKey: string; src: string; rev: string; threads: Thread[]; spliced: Spliced }
const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml", ".webp": "image/webp", ".pdf": "application/pdf", ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".txt": "text/plain" };

export async function serve(target: string, opts: { config?: string; set?: string[]; port: number; author?: string }) {
  const abs = path.resolve(target);
  await loadPlugins();   // every installed plugin: any page may come to use one
  const isDir = fs.statSync(abs).isDirectory();
  const root = isDir ? abs : path.dirname(abs);
  const files: string[] = [], fileIds = new Map<string, number>();
  const serveFile = (p: string) => {
    if (!fileIds.has(p)) { fileIds.set(p, files.length); files.push(p); }
    return `/__mdplus/file/${fileIds.get(p)}/${encodeURIComponent(path.basename(p))}`;
  };
  const pages = new Map<string, Page>(), clients = new Map<string, Set<http.ServerResponse>>(), watchers = new Map<string, fs.FSWatcher>();
  const reloadJs = fs.readFileSync(path.join(assetDir(), "reload.js"), "utf8") + "\n" + fs.readFileSync(path.join(assetDir(), "comments.js"), "utf8");
  // Comments made on the page are written to the note. The token, which only the served page
  // knows, keeps other web pages from posting edits to this server.
  const token = randomBytes(16).toString("hex");
  let author = opts.author ?? "";
  if (!author) try { author = os.userInfo().username; } catch { author = "me"; }
  const revOf = (src: string) => createHash("sha1").update(src).digest("hex").slice(0, 12);
  const urlOf = (file: string) => "/" + path.relative(root, file).split(path.sep).map(encodeURIComponent).join("/");

  function build(file: string): Page {
    const t0 = performance.now();
    // The page's version is that of the spliced source, known after the render.
    const edit = JSON.stringify({ token, rev: "__MDPLUS_REV__", author }).replace(/</g, "\\u003c");
    const r = render(fs.readFileSync(file, "utf8"), file, { ...opts, images: "serve", serveFile, sourceMap: true, reload: `window.__mdplusStyle = "__MDPLUS_STYLE__";\nwindow.__mdplusEdit = ${edit};\n${reloadJs}` });
    const src = r.spliced.src, rev = revOf(src);
    const html = r.html.replace("__MDPLUS_STYLE__", r.styleKey).replace("__MDPLUS_REV__", rev);
    const rel = (f: string) => path.relative(process.cwd(), f);
    for (const d of r.diags) process.stderr.write(`${rel(d.file ?? file)}${d.line ? `:${d.line}` : ""}: ${d.level}: ${d.message}\n`);
    process.stderr.write(`rendered ${rel(file)} in ${Math.round(performance.now() - t0)} ms\n`);
    const page = { file, deps: new Set(r.deps), html, styleKey: r.styleKey, src, rev, threads: r.threads, spliced: r.spliced };
    pages.set(urlOf(file), page);
    for (const dep of page.deps) watch(path.dirname(dep));
    return page;
  }

  const timers = new Map<string, NodeJS.Timeout>();
  function changed(p: string) {
    for (const [url, page] of pages) {
      if (!page.deps.has(p) || !clients.get(url)?.size) continue;
      clearTimeout(timers.get(url));
      timers.set(url, setTimeout(() => {
        let next: Page;
        try { next = build(page.file); } catch (e: any) { process.stderr.write(`mdplus: ${e.message}\n`); return; }
        const title = (/<title>(.*?)<\/title>/.exec(next.html)?.[1] ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
        const msg = JSON.stringify({ root: rootOf(next.html), title, styleKey: next.styleKey, rev: next.rev });
        for (const c of clients.get(url) ?? []) c.write(`event: update\ndata: ${msg}\n\n`);
      }, 40));
    }
  }
  function watch(dir: string) {
    if (watchers.has(dir)) return;
    try { watchers.set(dir, fs.watch(dir, (_ev, name) => name && changed(path.join(dir, name.toString())))); } catch { /* folder gone */ }
  }

  function index(): string {
    const list = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => !e.name.startsWith(".") && e.name !== "node_modules")
      .flatMap((e) => (e.isDirectory() ? list(path.join(dir, e.name)) : /\.(md|markdown)$/i.test(e.name) ? [path.join(dir, e.name)] : []));
    const items = list(root).map((f) => `<li><a href="${urlOf(f)}">${esc(path.relative(root, f))}</a></li>`).join("\n");
    return `<!doctype html><meta charset="utf-8"><title>${esc(path.basename(root))}</title><style>body{font:16px/1.6 -apple-system,sans-serif;max-width:40rem;margin:2rem auto;padding:0 16px}</style><h1>${esc(path.basename(root))}</h1><ul>${items}</ul>`;
  }

  // POST /__mdplus/comment: one edit (add, reply, resolve, suggest …) from the page, applied to the
  // note. It is refused unless the note on disk is still the version the page shows. "source" only
  // reads: a selection's source, for the Suggest composer.
  function comment(body: string): { code: number; out: object } {
    const e = JSON.parse(body);
    const page = pages.get(String(e.page));
    if (!page) return { code: 404, out: { error: "unknown page" } };
    const now = splice(fs.readFileSync(page.file, "utf8"), page.file);
    if (e.rev !== page.rev || now.src !== page.src) return { code: 409, out: { error: "The note changed since this page was drawn. Try again." } };
    try {
      const r = applyEdit(page.src, page.threads, e, author);
      if (e.op === "source") return { code: 200, out: { ok: true, text: r.text } };
      // Made on the spliced source, the edit is written to the one file it falls in.
      const c = now.toFile(changeOf(page.src, r.src));
      if (!c) return { code: 422, out: { error: "This edit would span two files of the note: comment within one file." } };
      const text = fs.readFileSync(c.file, "utf8");
      fs.writeFileSync(c.file, text.slice(0, c.start) + c.text + text.slice(c.end));
      changed(c.file);   // do not wait for the file watcher
      return { code: 200, out: { ok: true, exact: r.exact } };
    } catch (err: any) { return { code: 422, out: { error: err.message } }; }
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const send = (code: number, type: string, body: string | Buffer) => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
    try {
      if (url.pathname === "/__mdplus/comment") {
        const local = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? "");
        if (req.method !== "POST" || !local || req.headers["x-mdplus-token"] !== token) return send(403, "application/json", '{"error":"forbidden"}');
        let body = "";
        req.on("data", (d) => { body += d; if (body.length > 200_000) req.destroy(); });
        req.on("end", () => {
          let r: { code: number; out: object };
          try { r = comment(body); } catch (err: any) { r = { code: 400, out: { error: err.message } }; }
          send(r.code, "application/json", JSON.stringify(r.out));
        });
        return;
      }
      if (url.pathname === "/__mdplus/events") {
        const page = url.searchParams.get("page") ?? "";
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
        res.write(": connected\n\n");
        if (!clients.has(page)) clients.set(page, new Set());
        clients.get(page)!.add(res);
        req.on("close", () => clients.get(page)?.delete(res));
        return;
      }
      const m = /^\/__mdplus\/file\/(\d+)\//.exec(url.pathname);
      if (m && files[+m[1]]) return send(200, TYPES[path.extname(files[+m[1]]).toLowerCase()] ?? "application/octet-stream", fs.readFileSync(files[+m[1]]));
      if (url.pathname === "/") {
        if (!isDir) { res.writeHead(302, { location: urlOf(abs) }); return res.end(); }
        return send(200, "text/html; charset=utf-8", index());
      }
      const file = path.join(root, decodeURIComponent(url.pathname));
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(404, "text/plain", "not found");
      if (/\.(md|markdown)$/i.test(file)) return send(200, "text/html; charset=utf-8", build(file).html);
      return send(200, TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream", fs.readFileSync(file));
    } catch (e: any) {
      send(500, "text/plain", `mdplus: ${e.message}`);
    }
  });

  for (let port = opts.port; ; port++) {
    try {
      await new Promise<void>((ok, fail) => { server.once("error", fail); server.listen(port, "127.0.0.1", () => { server.off("error", fail); ok(); }); });
      console.log(`mdplus serve: http://127.0.0.1:${port}${isDir ? "/" : urlOf(abs)}`);
      return;
    } catch (e: any) {
      if (e.code !== "EADDRINUSE" || port > opts.port + 20) throw e;
    }
  }
}
