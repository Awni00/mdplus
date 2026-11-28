// Types the demo into a real VS Code window, like a person: one key at a time with small random
// pauses, a typo fixed with backspace, saves. Before every burst it checks that VS Code is the
// front app and that its main window is the demo window (title contains "mdplus-demo", the VS Code
// profile); otherwise it stops at once. After each save it checks the file on disk.
//   node drive.mjs <demo folder> [--instant [--hold ms]] [--settle ms] [--browser] [--hovers "x,y;c:x,y"] [--setup-only]
// See demo/README.md.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(process.argv[2]);
const note = path.join(dir, "notes.md");

const osa = (script) => execFileSync("osascript", ["-"], { input: script, encoding: "utf8" }).trim();
const q = (s) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);

const GUARD = `
  set fp to first application process whose frontmost is true
  if name of fp is not "Code" then error "stopped: VS Code is not the front app (" & name of fp & ")"
  if not (exists (first window of fp whose name contains "mdplus-demo")) then error "stopped: the demo window is gone"
  if value of attribute "AXMain" of (first window of fp whose name contains "mdplus-demo") is not true then error "stopped: the demo window is not VS Code's main window"`;

function burst(actions) {
  // actions: AppleScript lines inside "tell System Events"
  osa(`tell application "System Events"${GUARD}\n${actions.join("\n")}\nend tell`);
}

// One line of text, typed key by key; "\n" is Return.
const SPEED = 1.7, PAUSE = 0.7; // typing speed-up, and the scale of the pauses between steps
const pause = (ms) => sleep(ms * PAUSE);
function typeText(text, speed = SPEED) {
  const lines = [];
  for (const ch of text) {
    if (ch === "\n") lines.push("key code 36");
    else lines.push(`keystroke ${q(ch)}`);
    const d = ch === " " ? rand(0.06, 0.14) : /[.,;)]/.test(ch) ? rand(0.08, 0.18) : rand(0.025, 0.075);
    lines.push(`delay ${(d / speed).toFixed(3)}`);
  }
  // Short bursts keep the focus check frequent.
  for (let i = 0; i < lines.length; i += 40) burst(lines.slice(i, i + 40));
}
const backspace = (n) => burst(Array.from({ length: n }, () => `key code 51\ndelay ${rand(0.05, 0.09).toFixed(3)}`));
// What the note should hold so far; each save checks the file against it, so keystrokes lost to
// a dialog that took the focus stop the run instead of passing silently.
let expected = "";
function typeText2(text, speed) { expected += text; typeText(text, speed); }
async function save() {
  burst([`keystroke "s" using command down`]);
  await sleep(400);
  const got = fs.readFileSync(note, "utf8");
  if (got !== expected) throw new Error(`stopped: the note on disk is not what was typed (keystrokes lost?)\n--- expected end: ${JSON.stringify(expected.slice(-60))}\n--- got end: ${JSON.stringify(got.slice(-60))}`);
}

// The demo window is opened (and its workspace trusted) by hand, with the preview beside the note.
// The script never opens or closes windows: it resets the note, raises the window, focuses the
// editor and goes to the end of the file.
async function setup() {
  fs.copyFileSync(path.join(import.meta.dirname, "notes.start.md"), note);
  await sleep(800);
  const found = osa(`tell application "System Events" to tell process "Code" to return exists (first window whose name contains "mdplus-demo")`);
  if (found !== "true") throw new Error("stopped: no demo-vscode window on this Space; switch to its desktop first");
  // The demo browser windows (the previews) come up first, so no other app covers them.
  osa(`tell application "System Events" to tell process "Brave Browser"
    set frontmost to true
    repeat with b in (every window whose name starts with "Concentration of the sample mean")
      perform action "AXRaise" of b
    end repeat
  end tell`);
  await sleep(400);
  osa(`tell application "System Events" to tell process "Code"
    set frontmost to true
    perform action "AXRaise" of (first window whose name contains "mdplus-demo")
  end tell`);
  await sleep(600);
  console.log("window", osa(`tell application "System Events" to tell process "Code" to get {position, size} of (first window whose name contains "mdplus-demo")`));
  // First editor group; revert it to the reset file on disk (drops unsaved text from a stopped
  // run); end of file.
  burst([`keystroke "1" using command down`, "delay 0.3", `keystroke "p" using {command down, shift down}`, "delay 0.6",
    `keystroke "File: Revert File"`, "delay 0.6", "key code 36", "delay 0.8", `key code 125 using command down`]);
  await sleep(500);
  expected = fs.readFileSync(note, "utf8");
  // One test key, saved and checked, then removed: proves the keystrokes reach the file.
  burst([`keystroke "x"`]); expected += "x"; await save();
  burst(["key code 51"]); expected = expected.slice(0, -1); await save();
}

async function performance() {
  await pause(1200);
  typeText2("## Concentration {#sec:conc}\n\n");
  await save();
  await pause(700);
  typeText2("::: theorem (Chebyshev) {#thm:cheb}\nFor every $t > 0$,\n$$\n");
  typeText2("\\Prob{\\abs{\\bar X_n - \\mu} \\ge t} \\le \\frac{\\sigma^2}{n t^2}.\n$$ {#eq:cheb}\n:::\n\n");
  await save();
  await pause(1200);
  typeText2("By @thm:cheb and [-@eq:cheb], the mean concentates");
  await pause(400);
  backspace(5); expected = expected.slice(0, -5);
  typeText2("trates at rate $1/\\sqrt n$ ");
  await pause(600); // a pause before the citation
  typeText2("[see @cover, ch. 3].\n\n");
  await save();
  await pause(1000);
  typeText2("> [!tip] Sharper bounds\n> For bounded samples, Hoeffding's inequality gives the rate $e^{-2nt^2}$.\n");
  await save();
  await pause(1500);
}

// The pointer glides to each point (screen points) and rests there so the hover tip shows.
// Points come from --hovers "x,y;x,y;..." (read off a screenshot of the finished layout).
// With --browser the hovers and clicks go to the serve page: the demo browser window is raised,
// and before each move it must still be the front window (pages get hover events only then).
const BWIN = `(first window of fp whose name starts with "Concentration of the sample mean")`;
const BGUARD = `tell application "System Events"
  set fp to first application process whose frontmost is true
  if name of fp is not "Brave Browser" then error "stopped: the browser is not the front app (" & name of fp & ")"
  if not (exists ${BWIN}) then error "stopped: the demo browser window is gone"
  if value of attribute "AXMain" of ${BWIN} is not true then error "stopped: the demo page is not the browser's main window"
  return {position, size} of ${BWIN}
end tell`;

async function hovers() {
  // "x,y" hovers; "c:x,y" clicks (browser mode only, and only inside the demo browser window).
  const arg = process.argv[process.argv.indexOf("--hovers") + 1];
  const browser = process.argv.includes("--browser");
  if (browser) {
    osa(`tell application "System Events" to tell process "Brave Browser"
      set frontmost to true
      perform action "AXRaise" of (first window whose name starts with "Concentration of the sample mean")
    end tell`);
    await sleep(500);
  }
  const check = () => browser ? osa(BGUARD).split(", ").map(Number) : (burst([]), null);
  for (const item of arg.split(";")) {
    const click = item.startsWith("c:");
    const [x, y] = item.replace(/^c:/, "").split(",").map(Number);
    const b = check();
    if (click && !(b && x > b[0] && x < b[0] + b[2] && y > b[1] && y < b[1] + b[3])) throw new Error(`stopped: click ${x},${y} is not inside the demo browser window`);
    execFileSync(path.join(import.meta.dirname, "glide"), [String(x), String(y), "800", ...(click ? ["click"] : [])]);
    await sleep(click ? 2200 : 1800);
  }
  check();
  execFileSync(path.join(import.meta.dirname, "glide"), browser ? ["1650", "980", "800"] : ["1500", "900", "800"]); // rest away from the text
  await sleep(800);
}

// --instant: each chunk appears at once (whole lines per keystroke command), then a save and a
// hold long enough for the slowest preview to catch up. For the side-by-side with Quarto.
function typeInstant(text) {
  expected += text;
  const acts = [];
  text.split("\n").forEach((line, i) => { if (i) acts.push("key code 36"); if (line) acts.push(`keystroke ${q(line)}`); });
  burst(acts);
}
async function performanceInstant() {
  const hold = Number(process.argv.includes("--hold") ? process.argv[process.argv.indexOf("--hold") + 1] : 3000);
  const chunks = [
    "## Concentration {#sec:conc}\n\n",
    "::: theorem (Chebyshev) {#thm:cheb}\nFor every $t > 0$,\n$$\n\\Prob{\\abs{\\bar X_n - \\mu} \\ge t} \\le \\frac{\\sigma^2}{n t^2}.\n$$ {#eq:cheb}\n:::\n\n",
    "By @thm:cheb and [-@eq:cheb], the mean concentrates at rate $1/\\sqrt n$ [see @cover, ch. 3].\n\n",
    "> [!tip] Sharper bounds\n> For bounded samples, Hoeffding's inequality gives the rate $e^{-2nt^2}$.\n",
  ];
  await sleep(600);
  for (const c of chunks) { typeInstant(c); await save(); await sleep(hold); }
}

try {
  await setup();
  // --settle <ms>: wait after setup so slower previews (Quarto) finish rendering the reset note.
  if (process.argv.includes("--settle")) await sleep(Number(process.argv[process.argv.indexOf("--settle") + 1]));
  if (process.argv.includes("--instant")) await performanceInstant();
  else if (!process.argv.includes("--setup-only")) await performance();
  if (process.argv.includes("--hovers")) await hovers();
  console.log("done");
} catch (e) {
  console.error(String(e.stderr || e.message).trim());
  process.exit(1);
}
