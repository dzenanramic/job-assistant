import { Easing, Img, interpolate, spring, staticFile, useCurrentFrame } from "remotion";
import { COLOR, FPS } from "../brand.ts";
import type { ScreenName, Take, Takes } from "../take.ts";
import { rectOf, takeTime, type TimedShot } from "../timeline.ts";
import { useFormat } from "../useFormat.ts";
import { Logo } from "./Cards.tsx";
import { Pointer } from "./Pointer.tsx";

/*
 * A desktop Chrome window with its side panel open, in CSS pixels. The window is drawn;
 * what is inside the tab and the panel is filmed. The address is an invented one: a page we
 * wrote must not be shown under a real site's name.
 */
const HOST = "oglasi.example";
const TABS = 36, TOOLBAR = 40, HEADER = 40, EDGE = 8, PAGE = 872, PANEL = 384, PANEL_H = 600;
const WIDTH = EDGE + PAGE + EDGE + PANEL + EDGE;
const HEIGHT = TABS + TOOLBAR + HEADER + PANEL_H + EDGE;
const PAGE_AT = { left: EDGE, top: TABS + TOOLBAR };
const PANEL_AT = { left: EDGE + PAGE + EDGE, top: TABS + TOOLBAR + HEADER };
const CHROME = { frame: "#d5e2f7", bar: "#ffffff", field: "#eaf1fb", ink: "#1f1f1f", muted: "#474747" };
const UI = 'system-ui, "Segoe UI", sans-serif';

const Icon: React.FC<{ d: string; x: number; y: number; size?: number; color?: string }> = ({ d, x, y, size = 16, color = CHROME.muted }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} style={{ position: "absolute", left: x, top: y }}
    fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
const BACK = "M19 12H5M11 6l-6 6 6 6", FORWARD = "M5 12h14M13 6l6 6-6 6", RELOAD = "M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5";
const CLOSE = "M6 6l12 12M18 6L6 18", PLUS = "M12 5v14M5 12h14", MORE = "M12 5h.01M12 12h.01M12 19h.01";
const PIN = "M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7", INFO = "M12 11v6M12 7h.01";

const Window: React.FC<{ title: string; path: string }> = ({ title, path }) => (
  <>
    <div style={{ position: "absolute", inset: 0, background: CHROME.frame }} />
    <div style={{ position: "absolute", left: 10, top: 6, width: 240, height: TABS - 6, borderRadius: "10px 10px 0 0", background: CHROME.bar }} />
    <div style={{ position: "absolute", left: 24, top: 13, width: 190, overflow: "hidden", whiteSpace: "nowrap", font: `12px/16px ${UI}`, color: CHROME.ink }}>{title}</div>
    <Icon d={CLOSE} x={226} y={15} size={12} />
    <Icon d={PLUS} x={260} y={13} />
    <Icon d="M5 12h14" x={WIDTH - 92} y={11} size={14} />
    <Icon d="M5 5h14v14H5z" x={WIDTH - 60} y={12} size={12} />
    <Icon d={CLOSE} x={WIDTH - 28} y={11} size={14} />
    <div style={{ position: "absolute", left: 0, top: TABS, width: WIDTH, height: TOOLBAR, background: CHROME.bar }} />
    <Icon d={BACK} x={14} y={TABS + 12} />
    <Icon d={FORWARD} x={46} y={TABS + 12} color="#b0b0b0" />
    <Icon d={RELOAD} x={78} y={TABS + 12} />
    <div style={{ position: "absolute", left: 108, top: TABS + 6, width: WIDTH - 108 - 110, height: 28, borderRadius: 14, background: CHROME.field }} />
    <Icon d={INFO} x={118} y={TABS + 12} />
    <div style={{ position: "absolute", left: 142, top: TABS + 12, font: `13px/16px ${UI}`, color: CHROME.ink, whiteSpace: "nowrap" }}>
      {HOST}<span style={{ color: "#6b6b6b" }}>{path}</span>
    </div>
    {/* The pinned extension, pressed while its panel is open. */}
    <div style={{ position: "absolute", left: WIDTH - 100, top: TABS + 6, width: 28, height: 28, borderRadius: 14, background: CHROME.field }} />
    <div style={{ position: "absolute", left: WIDTH - 95, top: TABS + 11 }}><Logo size={18} /></div>
    <div style={{ position: "absolute", left: WIDTH - 62, top: TABS + 8, width: 24, height: 24, borderRadius: 12, background: "#c2d7f7", font: `600 12px/24px ${UI}`, textAlign: "center", color: "#0b3d91" }}>E</div>
    <Icon d={MORE} x={WIDTH - 28} y={TABS + 12} />
    <div style={{ position: "absolute", left: 0, top: TABS + TOOLBAR, width: WIDTH, height: HEIGHT - TABS - TOOLBAR, background: CHROME.bar }} />
    {/* The side panel's header, which Chrome draws. */}
    <div style={{ position: "absolute", left: PANEL_AT.left - EDGE, top: TABS + TOOLBAR, width: 1, height: HEIGHT, background: "#d3dbe8" }} />
    <div style={{ position: "absolute", left: PANEL_AT.left + 8, top: TABS + TOOLBAR + 11 }}><Logo size={18} /></div>
    <div style={{ position: "absolute", left: PANEL_AT.left + 34, top: TABS + TOOLBAR + 12, font: `600 13px/16px ${UI}`, color: CHROME.ink }}>Job Assistant</div>
    <Icon d={PIN} x={WIDTH - 66} y={TABS + TOOLBAR + 12} />
    <Icon d={CLOSE} x={WIDTH - 34} y={TABS + TOOLBAR + 12} />
  </>
);

type Camera = { x: number; y: number; scale: number };

/** The browser window, and a camera that shows all of it or moves close to one mark. */
export const Screen: React.FC<{ takes: Takes; takeId: string; shots: TimedShot[] }> = ({ takes, takeId, shots }) => {
  const frame = useCurrentFrame();
  const { stage, pointer } = useFormat();
  const index = Math.max(0, shots.findLastIndex((s) => frame >= s.start));
  const shot = shots[index]!;
  const inShot = Math.max(0, frame - shot.start);
  // Both screens share one clock, so what the other one showed at this moment is beside it.
  const t = takeTime(takes[shot.screen]!, shot, inShot);
  const image = (name: ScreenName) => {
    const take: Take = takes[name]!;
    const found = take.frames.findLast((f) => f.t <= t) ?? take.frames[0]!;
    return <Img src={staticFile(`takes/${takeId}/${name}/${found.file}`)} style={{ width: "100%", height: "100%", display: "block" }} />;
  };
  const visit = takes.page!.visits!.findLast((v) => v.t <= t) ?? takes.page!.visits![0]!;

  const camera = (s: TimedShot): Camera => {
    const whole = Math.min(stage.width / WIDTH, stage.height / HEIGHT);
    const name = s.focus ?? s.highlight;
    if (!name) return { scale: whole, x: (stage.width - WIDTH * whole) / 2, y: (stage.height - HEIGHT * whole) / 2 };
    const rect = rectOf(takes[s.screen]!, name);
    const at = s.screen === "panel" ? PANEL_AT : PAGE_AT;
    // Close enough to read, but never so close that the mark does not fit.
    const scale = Math.max(whole, Math.min(1.9, (stage.height * 0.9) / rect.height));
    // The mark in the middle, without showing past the window's edges.
    const clamp = (v: number, room: number, all: number) => (all <= room ? (room - all) / 2 : Math.min(0, Math.max(room - all, v)));
    return {
      scale,
      x: clamp(stage.width / 2 - (at.left + rect.x + rect.width / 2) * scale, stage.width, WIDTH * scale),
      y: clamp(stage.height / 2 - (at.top + rect.y + rect.height / 2) * scale, stage.height, HEIGHT * scale),
    };
  };
  const to = camera(shot), from = index ? camera(shots[index - 1]!) : to;
  const move = spring({ frame: inShot, fps: FPS, config: { damping: 200 }, durationInFrames: Math.min(26, shot.length) });
  const mix = (a: number, b: number) => a + (b - a) * move;
  const scale = mix(from.scale, to.scale), x = mix(from.x, to.x), y = mix(from.y, to.y);
  // Only as large as what is shown of the window, so its corners stay round.
  const box = {
    left: Math.max(0, x), top: Math.max(0, y),
    width: Math.min(stage.width, x + WIDTH * scale) - Math.max(0, x),
    height: Math.min(stage.height, y + HEIGHT * scale) - Math.max(0, y),
  };

  const lit = shot.highlight ? rectOf(takes[shot.screen]!, shot.highlight) : null;
  const light = lit ? interpolate(inShot, [8, 18, shot.length - 6, shot.length], [0, 1, 1, 0], {
    extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.quad),
  }) : 0;
  const origin = shot.screen === "panel" ? PANEL_AT : PAGE_AT;
  const pad = 8;

  return (
    <div style={{
      position: "absolute", left: stage.left + box.left, top: stage.top + box.top, width: box.width, height: box.height,
      borderRadius: 20, overflow: "hidden", boxShadow: "0 40px 90px -30px rgba(0,0,0,.7)",
    }}>
      <div style={{ position: "absolute", left: x - box.left, top: y - box.top, width: WIDTH, height: HEIGHT, scale: String(scale), transformOrigin: "0 0" }}>
        <Window title={visit.title} path={visit.path} />
        <div style={{ position: "absolute", ...PAGE_AT, width: PAGE, height: HEADER + PANEL_H, borderRadius: 8, overflow: "hidden" }}>{image("page")}</div>
        <div style={{ position: "absolute", ...PANEL_AT, width: PANEL, height: PANEL_H, overflow: "hidden", background: COLOR.paper }}>
          {image("panel")}
          <Pointer take={takes.panel!} t={t} scale={1} size={pointer / 2} />
        </div>
        {lit ? (
          <div style={{
            position: "absolute", opacity: light, borderRadius: 10,
            left: origin.left + lit.x - pad / 2, top: origin.top + lit.y - pad / 2, width: lit.width + pad, height: lit.height + pad,
            boxShadow: `0 0 0 3px ${COLOR.action}, 0 0 0 2000px rgba(17,24,39,.5)`,
          }} />
        ) : null}
      </div>
    </div>
  );
};
