// mdplus serve --lan: other devices need the key, and get notes and the files pages use only.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const cli = path.join(import.meta.dirname, "../dist/cli.js");
const ip = Object.values(os.networkInterfaces()).flat().find((a) => a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254."))?.address;
const skip = ip ? false : "this machine is not on a network";
let port = 5310;

function setup(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-lan-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
  put("notes/mdplus.yaml", "toc: false\n");
  put("notes/a.md", "# A\n\nSome text. ![p](p.svg)\n");
  put("notes/p.svg", "<svg/>");
  put("notes/.env", "SECRET=1\n");
  put("notes/data.csv", "1\n");
  put("notes/.hidden/k.md", "# K\n");
  return { dir, notes: path.join(dir, "notes"), env: { ...process.env, XDG_CONFIG_HOME: path.join(dir, "config") } };
}
async function serve(t, s, args = ["--lan"], at = (port += 25)) {
  const proc = spawn(process.execPath, [cli, "serve", s.notes, "--port", String(at), ...args], { env: s.env, stdio: ["ignore", "pipe", "ignore"] });
  const stop = () => new Promise((ok) => { if (proc.exitCode !== null || proc.signalCode) return ok(); proc.on("exit", ok); proc.kill(); });
  t.after(stop);
  let out = "";
  await new Promise((ok, fail) => { proc.stdout.on("data", (d) => { out += d; if (args.includes("--lan") ? /not encrypted/.test(out) : /http:/.test(out)) ok(); }); proc.on("exit", () => fail(new Error("serve exited"))); });
  const p = +/127\.0\.0\.1:(\d+)/.exec(out)[1];
  const ask = (host) => (url, headers = {}, method = "GET", body = "") => new Promise((ok, fail) => {
    const q = http.request({ host, port: p, path: url, headers, method }, (res) => { let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => ok({ status: res.statusCode, to: res.headers.location, cookie: res.headers["set-cookie"]?.[0], body: b })); });
    q.on("error", fail); q.end(body);
  });
  return { out, port: p, stop, key: /\?key=([\w-]+)/.exec(out)?.[1], local: ask("127.0.0.1"), other: ask(ip) };
}
const edit = (html) => JSON.parse(/window\.__mdplusEdit = (\{.*?\});/.exec(html)[1]);

test("serve without --lan: other devices cannot connect", { skip }, async (t) => {
  const s = await serve(t, setup(t), []);
  assert.equal((await s.local("/a.md")).status, 200);
  await assert.rejects(s.other("/a.md"), /ECONNREFUSED/);
});

test("serve --lan: the link's key is kept in a cookie, and nothing is sent without it", { skip }, async (t) => {
  const s = await serve(t, setup(t));
  for (const p of ["/", "/a.md", "/__mdplus/notes", "/__mdplus/events?page=/a.md", "/__mdplus/file/0/p.svg", "/a.md?key=wrong", "/a.md?key="]) {
    const r = await s.other(p);
    assert.equal(r.status, 403, p);
    assert.doesNotMatch(r.body, /Some text|__mdplusEdit/);
  }
  assert.equal((await s.other("/a.md", { cookie: "mdplus_key=wrong" })).status, 403);
  assert.equal((await s.other("/a.md", { host: `localhost:${s.port}` })).status, 403, "a local name from elsewhere is not local");
  assert.equal((await s.other(`/a.md?key=${s.key}`, { host: "evil.example" })).status, 403, "another site's name");
  const first = await s.other(`/a.md?key=${s.key}`);
  assert.equal(first.status, 302);
  assert.equal(first.to, "/a.md");
  assert.match(first.cookie, /^mdplus_key=[\w-]+; Path=\/; HttpOnly; SameSite=Lax/);
  assert.equal((await s.other(`//evil.example/?key=${s.key}`)).to?.startsWith("//") ?? false, false);
  assert.match((await s.other("/a.md", { cookie: first.cookie.split(";")[0] })).body, /Some text/);
  assert.equal((await s.local("/a.md")).status, 200, "this machine needs no key");
});

test("serve --lan: other devices get notes and what pages use, and no other file", { skip }, async (t) => {
  const s = await serve(t, setup(t)), cookie = `mdplus_key=${s.key}`;
  const note = (await s.other("/a.md", { cookie })).body;
  assert.equal((await s.other(/<img src="([^"]+)"/.exec(note)[1], { cookie })).body, "<svg/>");
  assert.equal((await s.other("/", { cookie })).status, 200);
  for (const p of ["/.env", "/data.csv", "/mdplus.yaml", "/p.svg", "/.hidden/k.md", "/.hidden/", "/%2e%2e/config/mdplus/serve-key", "/__mdplus/events?page=/.hidden/k.md"])
    assert.equal((await s.other(p, { cookie })).status, 404, p);
});

test("serve --lan: a comment from another device needs the key and the page's token", { skip }, async (t) => {
  const c = setup(t), s = await serve(t, c), cookie = `mdplus_key=${s.key}`;
  const { token, rev } = edit((await s.other("/a.md", { cookie })).body);
  const body = JSON.stringify({ page: "/a.md", op: "add", l: [2, 3], pieces: [{ t: "Some" }], text: "Why?", rev });
  assert.equal((await s.other("/__mdplus/comment", { "x-mdplus-token": token }, "POST", body)).status, 403);
  assert.equal((await s.other("/__mdplus/comment", { cookie }, "POST", body)).status, 403);
  assert.equal((await s.other("/__mdplus/comment", { cookie, "x-mdplus-token": token }, "POST", body)).status, 200);
  assert.match(fs.readFileSync(path.join(c.notes, "a.md"), "utf8"), /\{==Some==\}\{>>@\S+: Why\?<<\}/);
});

test("serve --lan: the key stays for later runs, until --new-key", { skip }, async (t) => {
  const c = setup(t), a = await serve(t, c);
  if (process.platform !== "win32") assert.equal(fs.statSync(path.join(c.env.XDG_CONFIG_HOME, "mdplus/serve-key")).mode & 0o777, 0o600);
  await a.stop();
  const b = await serve(t, c);
  assert.equal(b.key, a.key);
  await b.stop();
  const d = await serve(t, c, ["--lan", "--new-key"]);
  assert.notEqual(d.key, a.key);
  assert.equal((await d.other("/a.md", { cookie: `mdplus_key=${a.key}` })).status, 403);
});

test("serve --lan: a taken port is seen, and said", { skip }, async (t) => {
  const c = setup(t), at = (port += 25);
  const other = http.createServer(() => {});
  await new Promise((ok) => other.listen(at, "127.0.0.1", ok));
  t.after(() => other.close());
  const s = await serve(t, c, ["--lan"], at);
  assert.equal(s.port, at + 1);
  assert.match(s.out, new RegExp(`Port ${at} was taken`));
});

test("serve: a page that was away gets what it missed", async (t) => {
  const c = setup(t), s = await serve(t, c, []);
  const html = (await s.local("/a.md")).body, draw = /__mdplusDraw = "(\w+)"/.exec(html)[1];
  const events = (query) => new Promise((ok, fail) => {
    const q = http.get({ host: "127.0.0.1", port: s.port, path: `/__mdplus/events?page=/a.md${query}` }, (res) => { let b = ""; res.on("data", (d) => (b += d)); setTimeout(() => { q.destroy(); ok(b); }, 700); });
    q.on("error", (e) => e.code !== "ECONNRESET" && fail(e));
  });
  assert.doesNotMatch(await events(""), /event:/, "a first connection: the page is new");
  const same = await events(`&draw=${draw}`);
  assert.doesNotMatch(same, /event: update/, "nothing missed");
  assert.match(same, /event: token/);
  fs.appendFileSync(path.join(c.notes, "a.md"), "\nAdded while away.\n");
  const msg = JSON.parse(/event: update\ndata: (.*)/.exec(await events(`&draw=${draw}`))[1]);
  assert.match(msg.root, /Added while away/);
  assert.notEqual(msg.draw, draw);
  assert.equal(msg.token, edit(html).token);
});
