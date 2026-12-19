// The edit: which stretches of the raw take play, how fast, and what the video adds on top.
// One take per theme (public/<theme>/raw.mp4 and log.json, from `node revise.mjs take`). Times in
// a take are milliseconds after its sync flash (the log's zero); `sync` is where the flash is in
// raw.mp4, in seconds.
import light from "../public/light/log.json";
import dark from "../public/dark/log.json";

export const FPS = 30;
export type Theme = "light" | "dark";
export type Ev = { t: number; kind: string; x: number; y: number; to?: number[]; ms?: number; beat?: string; i?: number };
type Take = { win: { x: number; y: number; w: number; h: number }; sync: number; log: Ev[] };
const TAKES = { light: light as Take, dark: dark as Take };
export const WIN = TAKES.light.win;

export type Camera = { z: number; cx: number; cy: number }; // zoom, and the window point it centres on
export type Segment = {
  name: string; from: number; to: number; speed: number;
  title: string; sub: string; camera: Camera; pointer?: boolean; // pointer: false hides it (typing)
};

const WHOLE: Camera = { z: 1, cx: WIN.w / 2, cy: WIN.h / 2 };
const PANEL = (cy: number): Camera => ({ z: 2, cx: WIN.w * 0.75, cy }); // the panel alone, at the take's own resolution
const SPLIT: Camera = { z: 1.09, cx: 746, cy: WIN.h }; // from the editor text (line numbers out) to the page's right edge // editor and page, on the end of the note (kept inside the window)

export function timeline(theme: Theme) {
const { log: LOG, sync: SYNC } = TAKES[theme];
const at = (kind: string, beat?: string) => LOG.find((e) => e.kind === kind && (!beat || e.beat === beat))!.t;
// A beat plays from its "beat" mark to the first "cut" mark after it.
const span = (beat: string) => { const from = at("beat", beat); return { from, to: LOG.find((e) => e.kind === "cut" && e.t > from)!.t }; };
// The pointer's work in a beat sets where the panel camera looks (window points).
const inBeat = (beat: string, kind: string) => { const { from, to } = span(beat); return LOG.filter((e) => e.kind === kind && e.t >= from && e.t <= to); };
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const look = {
  hover: inBeat("hover", "move").at(-1)!.to![1] + 40, // the reference, with its card below
  fold: inBeat("fold", "click")[0].y + 90,           // the sketch line, with the proof below
  comment: inBeat("comment", "down")[0].y + 60,      // the phrase, with the comment box below
  review: mean(inBeat("review", "click").map((e) => e.y)), // the two cards
};

const COLLAB = "Built for real-time human-agent collaboration";
const SEGMENTS: Segment[] = [
  { name: "write", ...span("write"), speed: 2.2, pointer: false,
    title: "Write plain Markdown", sub: "The page updates as you type", camera: SPLIT },
  { name: "theorem", ...span("theorem"), speed: 2.4, pointer: false,
    title: "Math and numbered theorems", sub: "LaTeX with your own macros; theorems and equations numbered for you", camera: SPLIT },
  { name: "callout", ...span("callout"), speed: 2.2, pointer: false,
    title: "References, citations, callouts", sub: "@thm:chebyshev becomes a linked \u201cTheorem 1.1\u201d", camera: SPLIT },
  { name: "hover", ...span("hover"), speed: 1.2,
    title: "Point at a reference to see it", sub: "", camera: PANEL(look.hover) },
  { name: "fold", ...span("fold"), speed: 1.3,
    title: "Proofs fold to a sketch", sub: "Click to read the whole proof", camera: PANEL(look.fold) },
  { name: "comment", ...span("comment"), speed: 1.5,
    title: COLLAB, sub: "Leave comments on the page for your agent", camera: PANEL(look.comment) },
  { name: "agent", ...span("agent"), speed: 1.3,
    title: COLLAB, sub: "Your agent answers with suggested edits", camera: WHOLE },
  { name: "review", ...span("review"), speed: 1.5,
    title: COLLAB, sub: "Accept or reject each one in a click", camera: PANEL(look.review) },
];

const INTRO = 2.0 * FPS;
const OUTRO = 2.8 * FPS;
// Output frame where each segment starts.
const STARTS: number[] = [];
{
  let f = INTRO;
  for (const s of SEGMENTS) { STARTS.push(f); f += Math.round(((s.to - s.from) / 1000 / s.speed) * FPS); }
  STARTS.push(f);
}
const TOTAL = STARTS[STARTS.length - 1] + OUTRO;

// Output frame → take time (ms after the flash), or null outside the segments.
function takeTime(frame: number): { seg: number; t: number } | null {
  for (let i = 0; i < SEGMENTS.length; i++)
    if (frame >= STARTS[i] && frame < STARTS[i + 1]) return { seg: i, t: SEGMENTS[i].from + ((frame - STARTS[i]) / FPS) * 1000 * SEGMENTS[i].speed };
  return null;
}

const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
// The pointer at take time t (window points), replaying the driver's glides.
function pointer(t: number): { x: number; y: number; down: boolean } {
  let x = LOG[0].x, y = LOG[0].y, down = false;
  for (const e of LOG) {
    if (e.t > t) break;
    if (e.kind === "down") down = true;
    if (e.kind === "up") down = false;
    if ((e.kind === "move" || e.kind === "drag") && e.to) {
      const u = Math.min(1, (t - e.t) / (e.ms || 1));
      x = e.x + (e.to[0] - e.x) * ease(u); y = e.y + (e.to[1] - e.y) * ease(u);
    }
  }
  return { x, y, down };
}
const CLICKS = LOG.filter((e) => e.kind === "click" || e.kind === "down");
const AGENT = { start: at("agent-start"), edits: LOG.filter((e) => e.kind === "agent-edit").map((e) => e.t), done: at("agent-done") };
return { SYNC, SEGMENTS, INTRO, OUTRO, STARTS, TOTAL, takeTime, pointer, CLICKS, AGENT };
}
export type Timeline = ReturnType<typeof timeline>;
