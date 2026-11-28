// mdplus serve: renders in memory, watches every file a page depends on, and pushes the new
// content over Server-Sent Events; the page swaps it in place, keeping the scroll position.

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { rootOf } from "./page.js";
import { render } from "./render.js";
import { assetDir, esc } from "./types.js";

interface Page { file: string; deps: Set<string>; html: string; styleKey: string }
const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml", ".webp": "image/webp", ".pdf": "application/pdf", ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".txt": "text/plain" };

export async function serve(target: string, opts: { config?: string; set?: string[]; port: number }) {
  const abs = path.resolve(target);
  const isDir = fs.statSync(abs).isDirectory();
  const root = isDir ? abs : path.dirname(abs);
  const files: string[] = [], fileIds = new Map<string, number>();
  const serveFile = (p: string) => {
    if (!fileIds.has(p)) { fileIds.set(p, files.length); files.push(p); }
    return `/__mdplus/file/${fileIds.get(p)}/${encodeURIComponent(path.basename(p))}`;
  };
  const pages = new Map<string, Page>(), clients = new Map<string, Set<http.ServerResponse>>(), watchers = new Map<string, fs.FSWatcher>();
  const reloadJs = fs.readFileSync(path.join(assetDir(), "reload.js"), "utf8");
  const urlOf = (file: string) => "/" + path.relative(root, file).split(path.sep).map(encodeURIComponent).join("/");

  function build(file: string): Page {
    const t0 = performance.now();
    const r = render(fs.readFileSync(file, "utf8"), file, { ...opts, images: "serve", serveFile, reload: `window.__mdplusStyle = "__MDPLUS_STYLE__";\n${reloadJs}` });
    const html = r.html.replace("__MDPLUS_STYLE__", r.styleKey);
    const rel = path.relative(process.cwd(), file);
    for (const d of r.diags) process.stderr.write(`${rel}${d.line ? `:${d.line}` : ""}: ${d.level}: ${d.message}\n`);
    process.stderr.write(`rendered ${rel} in ${Math.round(performance.now() - t0)} ms\n`);
    const page = { file, deps: new Set(r.deps), html, styleKey: r.styleKey };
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
        const msg = JSON.stringify({ root: rootOf(next.html), title, styleKey: next.styleKey });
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

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const send = (code: number, type: string, body: string | Buffer) => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
    try {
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
