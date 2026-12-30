import { COLOR } from "../brand.ts";
import type { Take } from "../take.ts";

const PRESS = 420; // ms of recording

/** The recorded mouse, drawn large: the browser does not film its own cursor. */
export const Pointer: React.FC<{ take: Take; t: number; scale: number; size: number }> = ({ take, t, scale, size }) => {
  const next = take.pointer.findIndex((p) => p.t > t);
  const b = next < 0 ? take.pointer.at(-1) : take.pointer[next];
  const a = next > 0 ? take.pointer[next - 1]! : b;
  if (!a || !b) return null;
  const typing = take.typing.some((s) => t > s.from - 60 && t < s.to + 60);
  const p = b.t > a.t ? Math.min(1, (t - a.t) / (b.t - a.t)) : 1;
  const x = (a.x + (b.x - a.x) * p) * scale, y = (a.y + (b.y - a.y) * p) * scale;
  const click = take.clicks.findLast((c) => c <= t);
  const since = click === undefined ? 1 : Math.min(1, (t - click) / PRESS);
  const press = since < 1 ? Math.sin(Math.min(1, since * 2.2) * Math.PI) : 0;
  const ripple = (140 * size) / 74;
  return (
    <>
      <div style={{
        position: "absolute", left: x - ripple / 2, top: y - ripple / 2, width: ripple, height: ripple, borderRadius: ripple / 2,
        background: COLOR.action, opacity: since < 1 ? 0.32 * (1 - since) : 0, scale: String(0.3 + 0.7 * since),
      }} />
      <svg viewBox="0 0 24 24" width={size} height={size} style={{
        opacity: typing ? 0 : 1, position: "absolute", left: x - size * (5 / 24), top: y - size * (3 / 24), scale: String(1 - 0.16 * press),
        transformOrigin: "20% 12%", filter: "drop-shadow(0 5px 7px rgba(0,0,0,.35))",
      }}>
        <path d="M5 3v16.2l4.3-4 2.7 6.1 2.9-1.3-2.7-6h5.9z" fill="#111" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    </>
  );
};
