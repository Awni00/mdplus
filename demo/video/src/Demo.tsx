import { AbsoluteFill, Easing, Freeze, Img, OffthreadVideo, Sequence, interpolate, spring, staticFile, useCurrentFrame } from "remotion";
import { createContext, useContext } from "react";
import { FPS, WIN, timeline, type Camera, type Theme, type Timeline } from "./timeline";

// The look per theme: the canvas, its text, the agent chip.
const LOOKS = {
  light: { bg: "radial-gradient(1300px 760px at 82% -5%, #dbe3f6 0%, transparent 62%), radial-gradient(1000px 640px at -5% 105%, #ebe4d4 0%, transparent 60%), #f6f3ec",
    ink: "#1d1d1f", muted: "#6b6a66", accent: "#3b5bab", chip: "rgba(255,255,255,0.95)", chipRing: "#e8e4da", lockup: "lockup.svg",
    shadow: "0 40px 90px rgba(20,25,45,0.28), 0 6px 18px rgba(20,25,45,0.14), 0 0 0 1px rgba(0,0,0,0.10)" },
  dark: { bg: "radial-gradient(1300px 760px at 82% -5%, #2a3c70 0%, transparent 62%), radial-gradient(1000px 640px at -5% 105%, #2a2838 0%, transparent 60%), #121419",
    ink: "#f2f2f4", muted: "#a3a7b3", accent: "#8fa6e6", chip: "rgba(36,39,48,0.96)", chipRing: "#3a3f4d", lockup: "lockup-dark.svg",
    shadow: "0 40px 90px rgba(0,0,0,0.55), 0 6px 18px rgba(0,0,0,0.35), 0 0 0 1px rgba(255,255,255,0.10)" },
};
type Ctx = Timeline & { theme: Theme; look: (typeof LOOKS)["light"] };
const C = createContext<Ctx>(null as unknown as Ctx);
const use = () => useContext(C);
const FONT = '-apple-system, "SF Pro Display", "Helvetica Neue", sans-serif';

// The window on the canvas: its size in px, and where it sits.
const WW = 1560, WH = Math.round((WW * WIN.h) / WIN.w), WX = (1920 - WW) / 2, WY = 140;
const PX = WW / WIN.w; // px per window point

const Background = () => <AbsoluteFill style={{ background: use().look.bg }} />;

function camera({ SEGMENTS, STARTS }: Ctx, frame: number): Camera {
  // Each segment's camera, reached over 0.9 s from the previous one (the intro is the whole window).
  let prev: Camera = { z: 1, cx: WIN.w / 2, cy: WIN.h / 2 };
  for (let i = 0; i < SEGMENTS.length; i++) {
    const s = SEGMENTS[i], start = STARTS[i] + (i === 0 ? 0.6 * FPS : 0);
    if (frame < start) return prev;
    const u = interpolate(frame, [start, start + 0.9 * FPS], [0, 1], { extrapolateRight: "clamp", easing: Easing.bezier(0.45, 0, 0.2, 1) });
    if (frame < STARTS[i + 1] || i === SEGMENTS.length - 1) {
      return { z: prev.z + (s.camera.z - prev.z) * u, cx: prev.cx + (s.camera.cx - prev.cx) * u, cy: prev.cy + (s.camera.cy - prev.cy) * u };
    }
    prev = s.camera;
  }
  return prev;
}
// The content transform for a camera: scale z about (cx, cy), kept inside the window.
function transform(c: Camera) {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const tx = clamp(WW / 2 - c.cx * PX * c.z, WW - WW * c.z, 0), ty = clamp(WH / 2 - c.cy * PX * c.z, WH - WH * c.z, 0);
  return { tx, ty, z: c.z };
}

const Cursor = ({ x, y, down, scale }: { x: number; y: number; down: boolean; scale: number }) => (
  <svg width={30} height={42} viewBox="0 0 30 42" style={{ position: "absolute", left: x - 3, top: y - 2, transform: `scale(${scale * (down ? 0.9 : 1)})`, transformOrigin: "3px 2px", filter: "drop-shadow(0 2px 3px rgba(0,0,0,0.35))" }}>
    <path d="M3 2 L3 33 L10.5 26 L15.5 38 L20.5 36 L15.5 24.5 L25.5 24.5 Z" fill="#111" stroke="#fff" strokeWidth={2.2} strokeLinejoin="round" />
  </svg>
);

function Window({ frame }: { frame: number }) {
  const ctx = use(), { takeTime, pointer, SEGMENTS, STARTS, SYNC, CLICKS, theme, look } = ctx;
  const tt = takeTime(frame);
  const c = transform(camera(ctx, frame));
  const p = tt && SEGMENTS[tt.seg].pointer !== false ? pointer(tt.t) : null;
  return (
    <div style={{ position: "absolute", left: WX, top: WY, width: WW, height: WH, borderRadius: 14, overflow: "hidden", background: "#fff",
      boxShadow: look.shadow }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: WW, height: WH, transformOrigin: "0 0", transform: `translate(${c.tx}px, ${c.ty}px) scale(${c.z})` }}>
        {SEGMENTS.map((s, i) => (
          <Sequence key={s.name} from={STARTS[i]} durationInFrames={STARTS[i + 1] - STARTS[i]} layout="none">
            <OffthreadVideo src={staticFile(`${theme}/raw.mp4`)} muted playbackRate={s.speed}
              trimBefore={Math.round((SYNC + s.from / 1000) * FPS)} style={{ width: WW, height: WH, display: "block" }} />
          </Sequence>
        ))}
        {frame < STARTS[0] && <Still />}
        {frame >= STARTS[SEGMENTS.length] && <Still last />}
        {CLICKS.map((e) => {
          if (!tt) return null;
          const d = tt.t - e.t;
          if (d < 0 || d > 450) return null;
          const u = d / 450, r = 8 + 26 * Easing.out(Easing.cubic)(u);
          return <div key={e.t} style={{ position: "absolute", left: e.x * PX - r, top: e.y * PX - r, width: 2 * r, height: 2 * r, borderRadius: "50%",
            border: `${3 / c.z}px solid ${look.accent}`, opacity: 0.55 * (1 - u) }} />;
        })}
        {p && <Cursor x={p.x * PX} y={p.y * PX} down={p.down} scale={1 / c.z} />}
      </div>
    </div>
  );
}
// Before the first segment and after the last, the window shows the take's first or last frame.
const Still = ({ last = false }: { last?: boolean }) => {
  const { SEGMENTS, SYNC, theme } = use();
  return (
  <Freeze frame={0}>
    <OffthreadVideo src={staticFile(`${theme}/raw.mp4`)} muted
      trimBefore={Math.round((SYNC + (last ? SEGMENTS[SEGMENTS.length - 1].to - 100 : SEGMENTS[0].from) / 1000) * FPS)}
      style={{ position: "absolute", left: 0, top: 0, width: WW, height: WH }} />
  </Freeze>
  );
};

// Headline and subline, each faded in and out over a run of segments that share it: the
// collaboration section keeps one headline while its subline steps along.
function Headline({ frame }: { frame: number }) {
  const { SEGMENTS, STARTS, look } = use();
  const runs = (text: (i: number) => string) => {
    const out: { text: string; a: number; b: number }[] = [];
    SEGMENTS.forEach((_, i) => {
      const t = text(i), last = out[out.length - 1];
      if (last && last.text === t && last.b === STARTS[i]) last.b = STARTS[i + 1];
      else out.push({ text: t, a: STARTS[i], b: STARTS[i + 1] });
    });
    return out.filter((r) => r.text);
  };
  const line = (r: { text: string; a: number; b: number }, top: number, style: React.CSSProperties) => {
    if (frame < r.a - 10 || frame > r.b + 10) return null;
    const o = interpolate(frame, [r.a, r.a + 10, r.b - 8, r.b + 2], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    const y = interpolate(frame, [r.a, r.a + 14], [12, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
    return <div key={top + r.text + r.a} style={{ position: "absolute", top, left: 0, right: 0, textAlign: "center", opacity: o, transform: `translateY(${y}px)`, fontFamily: FONT, ...style }}>{r.text}</div>;
  };
  return (
    <>
      {runs((i) => SEGMENTS[i].title).map((r) => line(r, 34, { fontSize: 44, fontWeight: 650, color: look.ink, letterSpacing: "-0.015em" }))}
      {runs((i) => SEGMENTS[i].sub).map((r) => line(r, 93, { fontSize: 22, color: look.muted }))}
    </>
  );
}

function AgentChip({ frame }: { frame: number }) {
  const { takeTime, SEGMENTS, STARTS, AGENT, look } = use();
  const NAVY = look.accent;
  const tt = takeTime(frame);
  const seg = SEGMENTS.findIndex((s) => s.name === "agent");
  if (!tt || tt.seg !== seg) return null;
  const local = frame - STARTS[seg], len = STARTS[seg + 1] - STARTS[seg];
  const pop = spring({ frame: local - 4, fps: FPS, config: { damping: 14, stiffness: 160 } });
  const out = interpolate(local, [len - 10, len], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const n = AGENT.edits.filter((t) => tt.t >= t).length;
  const working = tt.t < AGENT.done;
  const text = n === 0 ? "Reading your comments" : `Suggested ${n} edit${n > 1 ? "s" : ""}`;
  const spin = (frame * 9) % 360;
  return (
    <div style={{ position: "absolute", left: "50%", top: WY + WH - 34, transform: `translateX(-50%) scale(${0.85 + 0.15 * pop})`, opacity: pop * out,
      display: "flex", alignItems: "center", gap: 14, padding: "14px 24px 14px 16px", borderRadius: 999, background: look.chip,
      boxShadow: "0 16px 40px rgba(0,0,0,0.25), 0 0 0 1px rgba(127,127,127,0.15)", fontFamily: FONT, fontSize: 22, color: look.ink, whiteSpace: "nowrap" }}>
      <div style={{ width: 34, height: 34, borderRadius: "50%", position: "relative",
        background: working ? `conic-gradient(from ${spin}deg, ${NAVY}, #9fb2e6, ${look.chipRing}, ${NAVY})` : NAVY }}>
        <div style={{ position: "absolute", inset: working ? 7 : 0, borderRadius: "50%", background: working ? look.chip : NAVY, display: "flex", alignItems: "center", justifyContent: "center" }}>
          {!working && <svg width="18" height="18" viewBox="0 0 18 18"><path d="M4 9.5 L7.5 13 L14 5.5" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>}
        </div>
      </div>
      <b style={{ fontWeight: 650 }}>Agent</b>
      <span style={{ color: look.muted }}>{text}</span>
      {working && <span style={{ letterSpacing: 2, color: NAVY }}>{".".repeat(1 + (Math.floor(frame / 8) % 3))}</span>}
    </div>
  );
}

function Card({ frame, from, to, children }: { frame: number; from: number; to: number; children: React.ReactNode }) {
  if (frame < from - 1 || frame > to + 1) return null;
  const o = interpolate(frame, [from, from + 12, to - 12, to], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const s = interpolate(frame, [from, from + 18], [0.96, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  return <AbsoluteFill style={{ opacity: o, transform: `scale(${s})`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", fontFamily: FONT }}>{children}</AbsoluteFill>;
}

export const Demo = ({ theme }: { theme: Theme }) => {
  const ctx: Ctx = { ...timeline(theme), theme, look: LOOKS[theme] };
  return <C.Provider value={ctx}><Scene /></C.Provider>;
};
function Scene() {
  const frame = useCurrentFrame();
  const { SEGMENTS, STARTS, INTRO, TOTAL, look } = use();
  const INK = look.ink, MUTED = look.muted, NAVY = look.accent;
  const end = STARTS[SEGMENTS.length];
  // The window rises in after the intro card and fades away before the outro card.
  const wIn = interpolate(frame, [INTRO - 14, INTRO + 6], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  const wOut = interpolate(frame, [end, end + 14], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill>
      <Background />
      <Card frame={frame} from={0} to={INTRO - 4}>
        <Img src={staticFile(look.lockup)} style={{ height: 120 }} />
        <div style={{ fontSize: 40, fontWeight: 600, color: INK, marginTop: 34, letterSpacing: "-0.01em" }}>Rich documents from simple Markdown</div>
        <div style={{ fontSize: 24, color: MUTED, marginTop: 14 }}>Math · Theorems · Cross-references · Citations · Callouts</div>
        <div style={{ fontSize: 24, color: MUTED, marginTop: 6 }}>Real-time preview · In-page annotations · VS Code extension · Agent skill</div>
      </Card>
      <div style={{ position: "absolute", inset: 0, opacity: wIn * wOut, transform: `translateY(${(1 - wIn) * 40}px)` }}>
        <Window frame={frame} />
        <Headline frame={frame} />
        <AgentChip frame={frame} />
      </div>
      <Card frame={frame} from={end + 6} to={TOTAL + 20}>
        <Img src={staticFile(look.lockup)} style={{ height: 110 }} />
        <div style={{ fontSize: 38, fontWeight: 600, color: INK, marginTop: 32 }}>Rich documents from simple Markdown</div>
        <div style={{ fontSize: 26, color: NAVY, marginTop: 18, fontFamily: '"SF Mono", Menlo, monospace' }}>npm install -g @awni/mdplus</div>
      </Card>
    </AbsoluteFill>
  );
}
