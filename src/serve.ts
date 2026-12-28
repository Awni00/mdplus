// mdplus serve: renders in memory, watches every file a page depends on, and pushes the new
// content over Server-Sent Events; the page swaps it in place, keeping the scroll position.
//
// Addresses are paths from the project (projectOf), whatever was named. For a folder, the notes in
// it can be reached; for a single note, those of the whole project. A folder's address shows its
// landing page. Files that are not notes are sent only from the folder that was named (for a note,
// its own); those that a page uses have addresses of their own (/__mdplus/file/).
//
// With --lan, other devices on the network are answered too, given the key (lan.ts). They get
// notes, folders of them and the files that pages use, and no other file.

import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { applyEdit, changeOf } from "./annotate.js";
import { type Spliced, splice } from "./include.js";
import { addresses, admit, isLocal, lanKey, localName, qr } from "./lan.js";
import { crumbs, isNote, landing, noteIndex, projectOf } from "./notes.js";
import { rootOf } from "./page.js";
import { loadPlugins } from "./plugins.js";
import { type RenderResult, render } from "./render.js";
import { type Thread, assetDir, esc } from "./types.js";

// `src` is the note with its includes spliced in: what the page was drawn from.
// `draw` is the version of the content shown: a page that was away says which it has.
interface Page { file: string; draw: string; deps: Set<string>; html: string; styleKey: string; src: string; rev: string; threads: Thread[]; spliced: Spliced }
// A landing page: its folder, and the files its introduction uses.
interface Folder { dir: string; draw: string; deps: Set<string>; html: string }
const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml", ".webp": "image/webp", ".pdf": "application/pdf", ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".txt": "text/plain" };

export async function serve(target: string, opts: { config?: string; set?: string[]; port: number; author?: string; lan?: boolean; newKey?: boolean }) {
  const abs = path.resolve(target);
  await loadPlugins();   // every installed plugin: any page may come to use one
  const isDir = fs.statSync(abs).isDirectory();
  const named = isDir ? abs : path.dirname(abs), project = projectOf(named, opts);
  const root = isDir ? abs : project, index = noteIndex(root, opts, isDir);
  const files: string[] = [], fileIds = new Map<string, number>();
  const serveFile = (p: string) => {
    if (!fileIds.has(p)) { fileIds.set(p, files.length); files.push(p); }
    return `/__mdplus/file/${fileIds.get(p)}/${encodeURIComponent(path.basename(p))}`;
  };
  const pages = new Map<string, Page>(), folders = new Map<string, Folder>(), clients = new Map<string, Set<http.ServerResponse>>(), watchers = new Map<string, fs.FSWatcher>();
  const liveJs = fs.readFileSync(path.join(assetDir(), "reload.js"), "utf8"), reloadJs = liveJs + "\n" + fs.readFileSync(path.join(assetDir(), "comments.js"), "utf8");
  // Comments made on the page are written to the note. The token, which only the served page
  // knows, keeps other web pages from posting edits to this server.
  const token = randomBytes(16).toString("hex");
  const key = opts.lan ? lanKey(opts.newKey) : "", name = opts.lan ? localName() : null;
  let author = opts.author ?? "";
  if (!author) try { author = os.userInfo().username; } catch { author = "me"; }
  const revOf = (src: string) => createHash("sha1").update(src).digest("hex").slice(0, 12);
  const urlOf = (file: string) => "/" + path.relative(project, file).split(path.sep).map(encodeURIComponent).join("/");
  const urlOfDir = (dir: string) => (dir === project ? "/" : `${urlOf(dir)}/`);
  const inside = (dir: string, f: string) => f === dir || f.startsWith(dir === path.sep ? dir : dir + path.sep);

  function build(file: string): Page {
    const t0 = performance.now();
    // The page's version is that of the spliced source, known after the render.
    const edit = JSON.stringify({ token, rev: "__MDPLUS_REV__", author }).replace(/</g, "\\u003c");
    const r = render(fs.readFileSync(file, "utf8"), file, { ...opts, images: "serve", serveFile, sourceMap: true, nav: { crumbs: crumbs(root, file, urlOfDir), file: path.relative(root, file).split(path.sep).join("/") }, reload: `window.__mdplusStyle = "__MDPLUS_STYLE__";\nwindow.__mdplusDraw = "__MDPLUS_DRAW__";\nwindow.__mdplusEdit = ${edit};\n${reloadJs}` });
    const src = r.spliced.src, rev = revOf(src);
    const draw = revOf(rootOf(r.html)), html = r.html.replace("__MDPLUS_STYLE__", r.styleKey).replace("__MDPLUS_REV__", rev).replace("__MDPLUS_DRAW__", draw);
    const rel = (f: string) => path.relative(process.cwd(), f);
    for (const d of r.diags) process.stderr.write(`${rel(d.file ?? file)}${d.line ? `:${d.line}` : ""}: ${d.level}: ${d.message}\n`);
    process.stderr.write(`rendered ${rel(file)} in ${Math.round(performance.now() - t0)} ms\n`);
    const page = { file, draw, deps: new Set(r.deps), html, styleKey: r.styleKey, src, rev, threads: r.threads, spliced: r.spliced };
    pages.set(urlOf(file), page);
    for (const dep of page.deps) watch(path.dirname(dep));
    return page;
  }

  async function buildFolder(dir: string): Promise<{ page: Folder; r: RenderResult }> {
    const url = urlOfDir(dir);
    const r = await landing(index, dir, (f) => (isNote(f) ? urlOf(f) : urlOfDir(f)), { ...opts, images: "serve", serveFile, reload: `window.__mdplusStyle = "__MDPLUS_STYLE__";\nwindow.__mdplusDraw = "__MDPLUS_DRAW__";\n${liveJs}` });
    const draw = revOf(rootOf(r.html)), page = { dir, draw, deps: new Set(r.deps), html: r.html.replace("__MDPLUS_STYLE__", r.styleKey).replace("__MDPLUS_DRAW__", draw) };
    folders.set(url, page);
    for (const f of index.folders) if (inside(dir, f)) watch(f);
    for (const dep of page.deps) watch(path.dirname(dep));
    return { page, r };
  }
  const later = (url: string, ms: number, fn: () => void) => { clearTimeout(timers.get(url)); timers.set(url, setTimeout(fn, ms)); };
  const event = (msg: object) => `event: update\ndata: ${JSON.stringify(msg)}\n\n`;
  const push = (url: string, msg: object) => { for (const c of clients.get(url) ?? []) c.write(event(msg)); };
  const folderMsg = (p: Folder, r: RenderResult) => ({ root: rootOf(p.html), title: plainTitle(p.html), styleKey: r.styleKey, draw: p.draw });
  const pageMsg = (p: Page) => ({ root: rootOf(p.html), title: plainTitle(p.html), styleKey: p.styleKey, rev: p.rev, draw: p.draw });
  const plainTitle = (html: string) => (/<title>(.*?)<\/title>/.exec(html)?.[1] ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

  const timers = new Map<string, NodeJS.Timeout>();
  function changed(p: string) {
    // A landing page: a note in it came, went or changed (or a folder did: a name without an extension).
    for (const [url, page] of folders) {
      if (!clients.get(url)?.size || !(page.deps.has(p) || (inside(page.dir, p) && (isNote(p) || !path.extname(p))))) continue;
      later(url, 80, () => {
        const before = rootOf(page.html);
        buildFolder(page.dir).then(({ page: next, r }) => {
          if (rootOf(next.html) !== before) push(url, folderMsg(next, r));
        }, (e) => process.stderr.write(`mdplus: ${e.message}\n`));
      });
    }
    for (const [url, page] of pages) {
      if (!page.deps.has(p) || !clients.get(url)?.size) continue;
      later(url, 40, () => {
        let next: Page;
        try { next = build(page.file); } catch (e: any) { process.stderr.write(`mdplus: ${e.message}\n`); return; }
        push(url, pageMsg(next));
      });
    }
  }
  const fileOf = (url: string) => path.join(project, decodeURIComponent(url)).replace(/(?<=.)[/\\]$/, "");
  // Beyond the folder that was named, and for other devices everywhere: notes, and folders of
  // them, that the list can reach.
  const listed = (file: string) => inside(root, file) && index.reaches(file) && inside(fs.realpathSync(project), fs.realpathSync(file));
  // A page back after a break (the device slept, serve was started again) gets what it missed. The
  // token goes along, as that of an earlier run is no longer good.
  async function catchUp(url: string, draw: string, res: http.ServerResponse) {
    const file = fileOf(url);
    if (!(pages.has(url) || index.reaches(file)) || !fs.existsSync(file)) return;
    if (isNote(file)) { const next = build(file); if (next.draw !== draw) res.write(event({ ...pageMsg(next), token })); else res.write(`event: token\ndata: ${JSON.stringify({ token, rev: next.rev })}\n\n`); return; }
    const { page: next, r } = await buildFolder(file);
    if (next.draw !== draw) res.write(event(folderMsg(next, r)));
  }
  function watch(dir: string) {
    if (watchers.has(dir)) return;
    try { watchers.set(dir, fs.watch(dir, (_ev, name) => name && changed(path.join(dir, name.toString())))); } catch { /* folder gone */ }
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

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const send = (code: number, type: string, body: string | Buffer) => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
    const say = (code: number, text: string) => send(code, "text/html; charset=utf-8", `<!doctype html><meta charset="utf-8"><title>mdplus</title><style>body{font:16px/1.6 -apple-system,sans-serif;max-width:40rem;margin:3rem auto;padding:0 16px}</style><p>${text}</p>`);
    try {
      // For this machine, and with --lan for devices that have the key: another web site's name made
      // to point here gets nothing.
      const here = isLocal(req);
      if (!here) {
        if (!opts.lan) return send(403, "text/plain", "mdplus serve answers only at localhost");
        const a = admit(req, url, key, name);
        if (a === "host") return send(403, "text/plain", "mdplus serve does not answer at this name");
        if (a === "key") return say(403, "This page needs the key of <code>mdplus serve --lan</code>. Open the link that it printed, or scan its code.");
        if (a !== "ok") { res.writeHead(302, { location: a.location, "set-cookie": a.cookie, "cache-control": "no-store", "referrer-policy": "no-referrer" }); res.end(); return; }
      }
      if (url.pathname === "/__mdplus/comment") {
        if (req.method !== "POST" || req.headers["x-mdplus-token"] !== token) return send(403, "application/json", '{"error":"forbidden"}');
        let body = "";
        req.on("data", (d) => { body += d; if (body.length > 200_000) req.destroy(); });
        req.on("end", () => {
          let r: { code: number; out: object };
          try {
            const at = fileOf(String(JSON.parse(body).page));
            r = here || (fs.existsSync(at) && listed(at)) ? comment(body) : { code: 404, out: { error: "unknown page" } };
          } catch (err: any) { r = { code: 400, out: { error: err.message } }; }
          send(r.code, "application/json", JSON.stringify(r.out));
        });
        return;
      }
      if (url.pathname === "/__mdplus/events") {
        const page = url.searchParams.get("page") ?? "", at = fileOf(page);
        if (!here && !(fs.existsSync(at) && listed(at))) return send(404, "text/plain", "not found");
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
        res.write(": connected\n\n");
        if (!clients.has(page)) clients.set(page, new Set());
        clients.get(page)!.add(res);
        req.on("close", () => clients.get(page)?.delete(res));
        const had = url.searchParams.get("draw");
        if (had !== null) catchUp(page, had, res).catch((e) => process.stderr.write(`mdplus: ${e.message}\n`));
        return;
      }
      const m = /^\/__mdplus\/file\/(\d+)\//.exec(url.pathname);
      if (m && files[+m[1]]) return send(200, TYPES[path.extname(files[+m[1]]).toLowerCase()] ?? "application/octet-stream", fs.readFileSync(files[+m[1]]));
      if (url.pathname === "/__mdplus/notes") {
        const notes = await index.list();
        return send(200, "application/json", JSON.stringify(notes.map((n) => ({ file: n.rel, title: n.text, open: n.open, href: urlOf(n.file) }))));
      }
      const go = (location: string) => { res.writeHead(302, { location }); res.end(); };
      if (url.pathname === "/" && !(isDir && root === project)) return go(isDir ? urlOfDir(root) : urlOf(abs));
      const file = fileOf(url.pathname);
      if (!inside(project, file) || file.includes("\0")) return send(404, "text/plain", "not found");
      if (!inside(root, file)) return say(404, `This address is outside the folder being served, <code>${esc(path.relative(project, root))}</code>. To move between all notes of the project, stop mdplus and run <code>mdplus serve</code> on the project's folder, <code>${esc(project)}</code>.`);
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      if (!stat || !((here && inside(named, file)) || ((stat.isDirectory() || isNote(file)) && listed(file)))) return send(404, "text/plain", "not found");
      if (stat.isDirectory()) {
        if (!url.pathname.endsWith("/")) return go(urlOfDir(file));   // so that its relative links resolve
        const t0 = performance.now(), { page } = await buildFolder(file);
        process.stderr.write(`listed ${path.relative(process.cwd(), file) || "."} in ${Math.round(performance.now() - t0)} ms\n`);
        return send(200, "text/html; charset=utf-8", page.html);
      }
      if (isNote(file)) return send(200, "text/html; charset=utf-8", build(file).html);
      return send(200, TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream", fs.readFileSync(file));
    } catch (e: any) {
      send(500, "text/plain", `mdplus: ${e.message}`);
    }
  });

  function announce(port: number, at: string) {
    const link = (host: string) => `http://${host}:${port}${at}?key=${key}`, ips = addresses(), hosts = [...(name ? [name] : []), ...ips];
    if (!hosts.length) return console.log("This machine is not on a network, so no other device can open it.");
    if (process.stdout.isTTY) console.log(`\n${qr(link(hosts[0]))}`);
    console.log(`\nOn another device in this network: ${link(hosts[0])}`);
    if (name && ips.length) console.log(`If that name is not found: ${ips.map(link).join("  ")}`);
    if (port !== opts.port) console.log(`Port ${opts.port} was taken, so links and bookmarks from other runs do not lead here.`);
    console.log("Whoever has this link can read these notes and comment on them. The connection is not encrypted.");
  }

  for (let port = opts.port; ; port++) {
    try {
      const listen = (s: net.Server, host: string) => new Promise<void>((ok, fail) => { s.once("error", fail); s.listen(port, host, () => { s.off("error", fail); ok(); }); });
      if (opts.lan) {
        // Tried at 127.0.0.1 first: a program there would not stop a server at every address.
        const probe = net.createServer((c) => c.destroy());
        await listen(probe, "127.0.0.1");
        await new Promise((ok) => probe.close(ok));
      }
      await listen(server, opts.lan ? "0.0.0.0" : "127.0.0.1");
      const at = isDir ? urlOfDir(root) : urlOf(abs);
      console.log(`mdplus serve: http://127.0.0.1:${port}${at}`);
      if (opts.lan) announce(port, at);
      return;
    } catch (e: any) {
      if (e.code !== "EADDRINUSE" || port > opts.port + 20) throw e;
    }
  }
}
