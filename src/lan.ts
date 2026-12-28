// mdplus serve --lan: which requests from other devices are answered. The link that serve prints
// carries a key; opening it keeps the key in a cookie, and nothing is sent without it. The key is
// kept in the user's config folder, so a bookmark or a scanned code works for later runs too.

import { spawnSync } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage } from "node:http";
import os from "node:os";
import path from "node:path";
import qrcode from "qrcode-generator";

const COOKIE = "mdplus_key";
const LOCAL = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const keyFile = () => path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "mdplus", "serve-key");

/** The saved key, made on first use; `renew` replaces it, which shuts out every device that has the old one. */
export function lanKey(renew = false): string {
  const file = keyFile();
  if (!renew) try { const k = fs.readFileSync(file, "utf8").trim(); if (/^[\w-]{20,}$/.test(k)) return k; } catch { /* none yet */ }
  const key = randomBytes(16).toString("base64url");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.rmSync(file, { force: true });   // so that the mode below holds for a file that was there
  fs.writeFileSync(file, key + "\n", { mode: 0o600 });
  return key;
}

/** This machine's addresses on the networks it is on. */
export const addresses = () => Object.values(os.networkInterfaces()).flatMap((l) => l ?? []).filter((a) => a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")).map((a) => a.address);

/** The name other devices find this machine by (Bonjour), which stays when its address changes; null if unknown. */
export function localName(): string | null {
  if (process.platform === "darwin") {
    const r = spawnSync("/usr/sbin/scutil", ["--get", "LocalHostName"], { encoding: "utf8" }), n = r.stdout?.trim();
    if (n) return `${n}.local`;
  }
  return /\.local$/i.test(os.hostname()) ? os.hostname() : null;
}

/** From this machine, to a local name: another web site's name made to point here is neither. */
export const isLocal = (req: IncomingMessage) => /^(::ffff:)?127\.|^::1$/.test(req.socket.remoteAddress ?? "") && LOCAL.test(req.headers.host ?? "");

const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

/** What to do with a request that is not local: answer it, refuse it, or (the link with the key)
 *  keep the key in a cookie and go to the address without it. */
export function admit(req: IncomingMessage, url: URL, key: string, name: string | null): "ok" | "host" | "key" | { cookie: string; location: string } {
  const host = (req.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
  if (host !== name?.toLowerCase() && !addresses().includes(host)) return "host";
  const given = url.searchParams.get("key");
  if (given !== null && same(given, key)) {
    url.searchParams.delete("key");
    // One leading slash: "//name" would lead to another site.
    return { cookie: `${COOKIE}=${key}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`, location: url.pathname.replace(/^\/+/, "/") + url.search };
  }
  const kept = (req.headers.cookie ?? "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  return kept !== undefined && same(kept, key) ? "ok" : "key";
}

/** The link as a QR code for the terminal: two rows of modules a line, in black on white of the
 *  fixed 256 colours (a theme may change the first 16), with the four modules of margin that readers expect. */
export function qr(text: string): string {
  const q = qrcode(0, "L");
  q.addData(text);
  q.make();
  const n = q.getModuleCount(), on = (r: number, c: number) => r >= 0 && c >= 0 && r < n && c < n && q.isDark(r, c);
  const rows: string[] = [];
  for (let r = -4; r < n + 4; r += 2) {
    let s = "";
    for (let c = -4; c < n + 4; c++) s += on(r, c) ? (on(r + 1, c) ? "█" : "▀") : on(r + 1, c) ? "▄" : " ";
    rows.push(`\x1b[38;5;16;48;5;231m${s}\x1b[0m`);
  }
  return rows.join("\n");
}
