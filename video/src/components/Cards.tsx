import type { CSSProperties } from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame } from "remotion";
import { COLOR, FONT, FPS } from "../brand.ts";
import type { Format } from "../format.ts";
import type { VideoSpec } from "../spec.ts";
import { useFormat } from "../useFormat.ts";
import { Words } from "./Words.tsx";

const page = ({ safe }: Format) => ({ padding: `${safe.top}px ${safe.side}px ${safe.bottom}px`, justifyContent: "center" }) as const;
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const display: CSSProperties = { fontFamily: FONT, fontWeight: 600, letterSpacing: "-0.02em", color: COLOR.white };

/** The extension's icon (extension/icons), redrawn: the largest file is 128 px. The middle bar is the marker. */
export const Logo: React.FC<{ size: number; scale?: number }> = ({ size, scale = 1 }) => (
  <svg viewBox="0 0 128 128" width={size} height={size} style={{ flexShrink: 0, scale: String(scale), opacity: Math.min(1, scale) }}>
    <rect width="128" height="128" rx="28" fill={COLOR.action} />
    <path d="M24 24h56v16H24zM24 88h72v16H24z" fill={COLOR.white} />
    <rect x="16" y="48" width="96" height="32" rx="8" fill={COLOR.soft} />
    <path d="M32 56h64v16H32z" fill="#1d4ed8" />
  </svg>
);

/** Opening line. The first line is there from frame 0, which is also the thumbnail. */
export const Hook: React.FC<{ lines: string[]; logo?: boolean; length: number }> = ({ lines, logo, length }) => {
  const frame = useCurrentFrame();
  const format = useFormat();
  const { size, centred } = format.hook;
  const step = Math.max(14, (length * 0.38) / Math.max(1, lines.length - 1));
  const leave = interpolate(frame, [length - 8, length], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) });
  return (
    <AbsoluteFill style={{
      ...page(format), gap: size * 0.3, opacity: 1 - leave, translate: `0 ${-160 * leave}px`,
      ...(centred ? { alignItems: "center", textAlign: "center" } : null),
    }}>
      {logo ? <Logo size={format.hook.logo} /> : null}
      {lines.map((line, i) => (
        <Words key={i} text={line} delay={i ? i * step : -30}
          style={{ ...display, fontSize: size, lineHeight: 1.12, ...(centred ? { maxWidth: 1400 } : null) }} />
      ))}
    </AbsoluteFill>
  );
};

/** One statement on its own, in a text-only video. */
export const Scene: React.FC<{ text: string; length: number }> = ({ text, length }) => {
  const format = useFormat();
  return (
    <AbsoluteFill style={page(format)}>
      <Words text={text} delay={2} leaveAt={length} style={{ ...display, fontSize: format.scene, lineHeight: 1.16 }} />
    </AbsoluteFill>
  );
};

export const End: React.FC<{ end: VideoSpec["end"] }> = ({ end }) => {
  const frame = useCurrentFrame();
  const format = useFormat();
  const size = format.end;
  const logo = spring({ frame: frame - 1, fps: FPS, config: { damping: 20, stiffness: 120 } });
  const text = (fontSize: number, fontWeight: number, color: string, top: number): CSSProperties =>
    ({ marginTop: top * size.gap, fontFamily: FONT, fontWeight, fontSize, lineHeight: 1.25, color });
  return (
    <AbsoluteFill style={{ ...page(format), alignItems: "center", textAlign: "center" }}>
      <Logo size={size.logo} scale={logo} />
      <Words text="Job Assistant" delay={5} style={{ ...display, marginTop: 30 * size.gap, fontSize: size.name }} />
      {end.lead ? <Words text={end.lead} delay={10} style={text(size.sub, 600, COLOR.white, 20)} /> : null}
      <Words text={end.tagline} delay={11} style={text(size.tagline, 500, COLOR.soft, 20)} />
      {end.note ? <Words text={end.note} delay={16} style={text(size.note, 600, COLOR.white, 80)} /> : null}
      {end.small ? <Words text={end.small} delay={22} style={text(size.small, 400, COLOR.soft, 56)} /> : null}
    </AbsoluteFill>
  );
};
