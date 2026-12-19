// Drives the "revise a note with an agent" demo in a VS Code instance of its own, over the Chrome
// DevTools Protocol (playwright-core), so no OS input permission is needed: keys go to the
// workbench, mouse moves and clicks into the mdplus panel's webview. The OS pointer does not move;
// every pointer move and click is logged with its time, and the video draws the pointer from that
// log. See demo/README.md.
//   node revise.mjs setup [--theme light|dark]
//                                    reset the note, lay out the window (editor | panel); VS Code
//                                    takes the theme and the panel follows it
//   node revise.mjs <beat> [--log f] run one beat (see BEATS below)
//   node revise.mjs take <out dir>   setup, then record every beat in one take: <out>/raw.mp4
//                                    (screen, no OS cursor) and <out>/log.json (pointer, beats)
import { chromium } from "./video/node_modules/playwright-core/index.mjs";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const HERE = import.meta.dirname;
const NOTE = path.join(HERE, "workspace/revise.md");
const PORT = Number(process.env.DEMO_PORT || 9223);
const WIN = { x: 6, y: 45, w: 1500, h: 869 }; // screen points; the recording crops to this
const THEME = process.argv.includes("--theme") ? process.argv[process.argv.indexOf("--theme") + 1] : "light";
const THEMES = { light: "Default Light Modern", dark: "Default Dark Modern" }; // VS Code's default themes

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.connectOverCDP(`http://localhost:${PORT}`);
const page = browser.contexts()[0].pages()[0];

// ---- pointer, with a log for the video --------------------------------------------------------
const logFile = process.argv.includes("--log") ? process.argv[process.argv.indexOf("--log") + 1] : null;
const log = [];
const t0 = Date.now();
let at = { x: WIN.w * 0.8, y: WIN.h * 0.75 };
const mark = (kind, extra = {}) => log.push({ t: Date.now() - t0, kind, x: Math.round(at.x), y: Math.round(at.y), ...extra });
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
async function glide(x, y, ms = 700, { drag = false } = {}) {
  const from = { ...at }, steps = Math.max(8, Math.round(ms / 16));
  mark(drag ? "drag" : "move", { to: [Math.round(x), Math.round(y)], ms });
  for (let i = 1; i <= steps; i++) {
    const e = ease(i / steps);
    at = { x: from.x + (x - from.x) * e, y: from.y + (y - from.y) * e };
    await page.mouse.move(at.x, at.y);
    await sleep(ms / steps);
  }
}
async function click(x, y, ms = 700) {
  await glide(x, y, ms); await sleep(90);
  mark("click"); await page.mouse.down(); await sleep(70); await page.mouse.up();
}
async function select(a, b, ms = 650) {
  await glide(a.x, a.y, 750); await sleep(120);
  mark("down"); await page.mouse.down();
  await glide(b.x, b.y, ms, { drag: true }); await sleep(100);
  mark("up"); await page.mouse.up();
}
async function type(text, cps = 14) {
  mark("type", { text });
  for (const ch of text) { await page.keyboard.type(ch); await sleep((1000 / cps) * (0.6 + Math.random() * 0.9) * (ch === " " ? 1.5 : 1)); }
}
// Types a list of pieces into the editor: a string key by key, { ins } in one piece (a label or a
// citation, so the page never shows it half typed as "??").
async function write(pieces, cps = 18) {
  for (const p of pieces) {
    if (typeof p === "string") await type(p, cps);
    else { mark("type", { text: p.ins }); await page.keyboard.insertText(p.ins); await sleep(400); }
  }
}

// ---- VS Code and the panel ---------------------------------------------------------------------
async function command(name) {
  await page.keyboard.press("Meta+Shift+P"); await sleep(400);
  await page.keyboard.type(name, { delay: 8 }); await sleep(600);
  await page.keyboard.press("Enter"); await sleep(700);
}
async function panel() {
  for (let i = 0; i < 20; i++) {
    for (const f of page.frames().filter((f) => f.url().startsWith("vscode-webview")))
      if (await f.evaluate(() => !!document.querySelector(".title-block, h1")).catch(() => false)) return f;
    await sleep(250);
  }
  throw new Error("stopped: the mdplus panel is not open");
}
// The rectangle (window coordinates) of the first occurrence of `text` on the page, after `after`.
async function textBox(frame, text, after = "") {
  const off = await (await frame.frameElement()).boundingBox();
  const r = await frame.evaluate(([s, after]) => {
    const w = document.createTreeWalker(document.querySelector(".mdplus-main, main") || document.body, NodeFilter.SHOW_TEXT);
    let seen = !after;
    for (let n; (n = w.nextNode()); ) {
      if (!seen) { if (n.data.includes(after)) seen = true; else continue; }
      const i = n.data.indexOf(s);
      if (i < 0) continue;
      const g = document.createRange(); g.setStart(n, i); g.setEnd(n, i + s.length);
      const q = [...g.getClientRects()];
      return { l: q[0].left, t: q[0].top, r: q.at(-1).right, b: q.at(-1).bottom, my: (q[0].top + q[0].bottom) / 2, my2: (q.at(-1).top + q.at(-1).bottom) / 2 };
    }
  }, [text, after]);
  if (!r) throw new Error(`stopped: "${text}" is not on the page`);
  return { a: { x: off.x + r.l + 1, y: off.y + r.my }, b: { x: off.x + r.r - 1, y: off.y + r.my2 } };
}
async function center(locator) {
  const bb = await locator.boundingBox();
  if (!bb) throw new Error("stopped: a button is not on the page");
  return { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 };
}
// What the user types at the end of the note, beat by beat (TYPED[beat]).
const TYPED = {
  write: ["\n## Bounded samples {#sec:hoeffding}\n\nWith more assumptions on the tail, the decay in $\\eps$ becomes exponential.\n"],
  theorem: ["\n::: theorem (Hoeffding) {#thm:hoeffding}\nIf $a \\le X \\le b$, then for every $\\eps > 0$,\n\n",
    "$$ \\Prob\\big(|\\bar X_n - \\mu| \\ge \\eps\\big) \\le 2 \\exp\\Big(-\\frac{2 n \\eps^2}{(b - a)^2}\\Big). $$ {#eq:hoeffding}\n:::\n"],
  callout: ["\n> [!tip] Which bound to use\n> ", { ins: "@thm:chebyshev" }, " needs only a finite variance; ", { ins: "@thm:hoeffding" },
    " needs bounded samples ", { ins: "[@cover, ch. 11]" }, "."],
};
const typed = (beats) => beats.flatMap((b) => TYPED[b]).map((p) => (typeof p === "string" ? p : p.ins)).join("");
// The agent's turn, scripted: what an agent would write after `mdplus comments revise.md`. Each
// edit goes to the note on disk, as an agent's would; VS Code reloads it and the panel follows.
const AGENT_EDITS = [
  ["{==very slowly==}{>>@Author: How slowly? Give the rate.<<}", "{~~very slowly~>only like $1/\\eps^2$~~}{>>@agent: The rate you asked for.<<}"],
  ["With more assumptions on the tail, the decay", "With more assumptions{-- on the tail--}{>>@agent: Not needed.<<}, the decay"],
];
function agentEdit(i) {
  const [from, to] = AGENT_EDITS[i], text = fs.readFileSync(NOTE, "utf8");
  if (!text.includes(from)) throw new Error(`stopped: agent edit ${i + 1} does not apply`);
  fs.writeFileSync(NOTE, text.replace(from, () => to));
  mark("agent-edit", { i });
}
async function card(f, text) { // the action buttons of the card whose text contains `text`
  const t = f.locator(".cm-thread", { hasText: text }).first();
  await t.waitFor({ timeout: 4000 });
  return t;
}
// The video shows comments on a selection only, so the button a block shows under the pointer
// (for a comment on the whole block) is hidden in the panel. Some updates replace the page's
// document, so the style goes back in every 100 ms for as long as the driver runs.
function keepBlockButtonHidden() {
  const hide = () => {
    if (document.getElementById("demo-css")) return;
    const s = document.createElement("style"); s.id = "demo-css"; s.textContent = "#cm-blk{display:none!important}";
    document.head.appendChild(s);
  };
  (async () => {
    for (;;) {
      for (const f of page.frames().filter((f) => f.url().startsWith("vscode-webview"))) await f.evaluate(hide).catch(() => {});
      await sleep(100);
    }
  })();
}
async function save() { await page.keyboard.press("Meta+1"); await sleep(150); await page.keyboard.press("Meta+S"); await sleep(500); }

// ---- beats -------------------------------------------------------------------------------------
const BEATS = {
  async setup() {
    fs.copyFileSync(path.join(HERE, "revise.start.md"), NOTE);
    await page.evaluate(([x, y, w, h]) => { window.moveTo(x, y); window.resizeTo(w, h); }, [WIN.x, WIN.y, WIN.w, WIN.h]);
    // Beats save the note, so no editor is dirty and closing them asks nothing (a native "save
    // changes?" dialog cannot be answered over CDP).
    await page.keyboard.press("Meta+1"); await sleep(150); await command("File: Revert File");
    await command("View: Close All Editors"); await sleep(400);
    // The theme goes in the demo instance's user settings (DEMO_USER_DATA: its --user-data-dir),
    // which VS Code applies at once; the panel follows VS Code's theme.
    const userSettings = path.join(process.env.DEMO_USER_DATA || "", "User/settings.json");
    if (!process.env.DEMO_USER_DATA) throw new Error("stopped: set DEMO_USER_DATA to the demo VS Code's --user-data-dir");
    let us = {}; try { us = JSON.parse(fs.readFileSync(userSettings, "utf8")); } catch {}
    us["workbench.colorTheme"] = THEMES[THEME];
    us["mdplus.preview.zoom"] = 0.9; // the title fits on one line, the cards beside the text
    fs.mkdirSync(path.dirname(userSettings), { recursive: true }); fs.writeFileSync(userSettings, JSON.stringify(us, null, 2));
    await sleep(1500);
    const sidebar = await page.evaluate(() => document.querySelector(".part.sidebar")?.getBoundingClientRect().width || 0);
    if (sidebar > 0) { await page.keyboard.press("Meta+B"); await sleep(400); }
    await page.keyboard.press("Meta+P"); await sleep(400);
    await page.keyboard.type("revise.md", { delay: 10 }); await sleep(600);
    await page.keyboard.press("Enter"); await sleep(800);
    await command("mdplus: Open preview to the side"); await sleep(1500);
    await command("View: Reset Editor Group Sizes");
    await page.keyboard.press("Meta+1"); await page.keyboard.press("Meta+ArrowDown"); // the cursor at the end of the note
    await panel();
    keepBlockButtonHidden();
  },
  // The user writes a second section at the end of the note; the page follows every key.
  async write() { await page.keyboard.press("Meta+1"); await sleep(100); await write(TYPED.write); await sleep(1200); },
  async theorem() { await write(TYPED.theorem); await sleep(1500); },
  async callout() {
    await write(TYPED.callout); await sleep(1500);
    mark("cut"); await save();
    const want = fs.readFileSync(path.join(HERE, "revise.start.md"), "utf8") + typed(["write", "theorem", "callout"]);
    if (fs.readFileSync(NOTE, "utf8") !== want) throw new Error("stopped: the typed note is not as scripted");
    await page.mouse.click(WIN.w - 30, 300); await sleep(500); // focuses the webview, off the record
  },
  // Pointing at a reference shows what it names.
  async hover() {
    const f = await panel();
    const r = await textBox(f, "Theorem 1.1", "Which bound");
    await glide((r.a.x + r.b.x) / 2, r.a.y, 900);
    await sleep(2400);
  },
  // The user comments on "very slowly" from the page.
  async comment() {
    const f = await panel();
    if (!TAKE) await click(WIN.w - 30, 300, 300); // focuses the webview (the first click into it is eaten)
    const s = await textBox(f, "very slowly");
    await select(s.a, s.b);
    await sleep(500);
    await click(...Object.values(await center(f.locator("#cm-pill [data-do=comment]"))));
    await sleep(500);
    await type("How slowly? Give the rate.");
    await sleep(400); mark("key", { key: "⌘↵" }); await page.keyboard.press("Meta+Enter");
    await sleep(1200);
    await save();
  },
  // Off screen, the agent reads the thread and answers with two suggested edits.
  async agent() {
    await glide(WIN.w * 0.93, WIN.h * 0.9, 900); // the pointer rests out of the way
    mark("agent-start");
    await sleep(1600); agentEdit(0);
    await sleep(1400); agentEdit(1);
    await sleep(600); mark("agent-done");
    await sleep(1600);
  },
  // The user accepts the replacement and rejects the deletion.
  async review() {
    const f = await panel();
    const acc = await card(f, "The rate you asked for");
    await glide(...Object.values(await center(acc)), 900); await sleep(700);
    await click(...Object.values(await center(acc.locator("[data-act=accept]"))), 450);
    await sleep(1500); await save();
    const rej = await card(f, "Not needed");
    await glide(...Object.values(await center(rej)), 800); await sleep(600);
    await click(...Object.values(await center(rej.locator("[data-act=reject]"))), 450);
    await sleep(1300); mark("cut"); // the video ends on the rejected suggestion gone
    await glide(WIN.w * 0.3, WIN.h * 0.6, 700); // off the page, so no block shows its Comment button
    await sleep(800); await save();
  },
  // The user scrolls up to the proof, folded to its sketch line (`::: proof-`), opens it and folds
  // it again (a re-render, at the next save, would fold it anyway). Scrolled to the top, opening
  // it moves nothing above it.
  async fold() {
    const f = await panel();
    await glide(WIN.w * 0.53, WIN.h * 0.42, 800); await sleep(150); // in the page's left margin, off the blocks
    mark("scroll");
    for (let i = 0; i < 14 && (await f.evaluate(() => document.scrollingElement.scrollTop)) > 0; i++) { await page.mouse.wheel(0, -45); await sleep(45); }
    await sleep(500);
    const head = async () => { const bb = await f.locator("details summary").first().boundingBox(); return [bb.x + 70, bb.y + bb.height / 2]; };
    await click(...(await head()), 800);
    await sleep(2200);
    await click(...(await head()), 400);
    await sleep(1000);
  },
};

// One take: the screen recording starts, a black flash marks the log's zero in the video (found
// later by its brightness), then the beats run back to back.
// Seconds into the recording of the first black frame (the flash).
function findFlash(file) {
  const r = spawnSync("ffmpeg", ["-v", "error", "-t", "10", "-i", file, "-vf", "scale=160:-1,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-", "-f", "null", "-"], { encoding: "utf8" });
  const lines = r.stdout.split("\n");
  for (let i = 0; i < lines.length - 1; i++) {
    const t = /pts_time:([\d.]+)/.exec(lines[i]), y = /YAVG=([\d.]+)/.exec(lines[i + 1]);
    if (t && y && Number(y[1]) < 40) return Number(t[1]);
  }
  throw new Error("stopped: no sync flash in the recording");
}
const ORDER = ["write", "theorem", "callout", "hover", "fold", "comment", "agent", "review"];
let TAKE = false;
async function take(out) {
  TAKE = true;
  fs.mkdirSync(out, { recursive: true });
  await BEATS.setup();
  await sleep(1500);
  const crop = `crop=${WIN.w * 2}:${(WIN.h - 0) * 2}:${WIN.x * 2}:${WIN.y * 2}`;
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "avfoundation", "-capture_cursor", "0", "-pixel_format", "bgr0",
    "-framerate", "30", "-i", `${process.env.DEMO_SCREEN || "2"}:none`, "-vf", crop, "-c:v", "libx264", "-preset", "ultrafast",
    "-crf", "12", "-pix_fmt", "yuv420p", path.join(out, "raw.mp4")], { stdio: ["pipe", "inherit", "inherit"] });
  await sleep(1500);
  await click(WIN.w - 30, 300, 300); // focuses the webview, before the take's zero
  await sleep(1000);
  await page.evaluate(() => { const d = document.createElement("div"); d.id = "sync"; d.style.cssText = "position:fixed;inset:0;background:#000;z-index:99999"; document.body.appendChild(d); });
  log.length = 0; const zero = Date.now(); mark("sync");
  await sleep(250);
  await page.evaluate(() => document.getElementById("sync").remove());
  const base = t0; // marks are relative to t0; shift them to the flash
  // Each beat plays from its "beat" mark to its "cut" mark (or the next beat).
  for (const b of ORDER) { await sleep(b === "write" ? 600 : 1000); mark("beat", { beat: b }); await BEATS[b](); if (b !== "callout") mark("cut"); }
  mark("end"); await sleep(1500);
  ff.stdin.write("q"); await new Promise((r) => ff.on("close", r));
  for (const e of log) e.t -= zero - base;
  fs.writeFileSync(path.join(out, "log.json"), JSON.stringify({ win: WIN, scale: 2, theme: THEME, sync: findFlash(path.join(out, "raw.mp4")), log }, null, 1));
}

const beat = process.argv[2];
try {
  if (beat === "take") { await take(path.resolve(process.argv[3] || "take")); console.log("done take"); process.exit(0); }
  if (!BEATS[beat]) throw new Error(`usage: node revise.mjs <${Object.keys(BEATS).join("|")}> [--log file]`);
  await BEATS[beat]();
  if (logFile) fs.writeFileSync(logFile, JSON.stringify({ beat, win: WIN, log }, null, 1));
  console.log("done", beat);
  process.exit(0);
} catch (e) {
  console.error(String(e.message || e));
  process.exit(1);
}
