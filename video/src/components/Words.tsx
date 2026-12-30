import type { CSSProperties } from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { COLOR } from "../brand.ts";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/**
 * Text that rises into place word by word. *Stars* mark emphasised words: once they
 * are up, a marker sweeps over them, as it does over a line of the CV in the panel.
 */
export const Words: React.FC<{ text: string; delay?: number; leaveAt?: number; style?: CSSProperties }> = ({
  text, delay = 0, leaveAt = Infinity, style,
}) => {
  const frame = useCurrentFrame();
  const words = text.split("*").flatMap((part, i) =>
    part.split(" ").filter(Boolean).map((word) => ({ word, strong: i % 2 === 1 })));
  const leave = leaveAt === Infinity ? 0 : interpolate(frame, [leaveAt - 5, leaveAt], [0, 1], clamp);
  const first = words.findIndex((w) => w.strong);
  return (
    // Lines sit a little apart, so that the marker of one does not cover the next.
    // The side padding keeps the marker inside the text's own margin.
    <div style={{ padding: "0 0.12em", textWrap: "balance", opacity: 1 - leave, translate: `0 ${-14 * leave}px`, ...style }}>
      {words.map(({ word, strong }, i) => {
        const p = interpolate(frame, [delay + i * 2, delay + i * 2 + 12], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
        // One word after the other, so that a run of them is swept left to right.
        const from = delay + words.length * 2 + 4 + (i - first) * 4;
        const swept = strong ? interpolate(frame, [from, from + 5], [0, 1], clamp) : 0;
        // The marker spans the space to the next emphasised word; a full stop is not marked.
        const joined = strong && words[i + 1]?.strong;
        const box: CSSProperties = { padding: "0 0.12em", margin: "0 -0.12em" };
        return (
          <span key={i}>
            {/* No wrap between a word and its punctuation: "*word*." is two parts. */}
            {i > 0 && !/^[.,!?…]/.test(word) ? " " : ""}
            <span style={{ display: "inline-block", position: "relative", opacity: p, translate: `0 ${(1 - p) * 0.45}em` }}>
              {word}
              {strong ? (
                <span style={{
                  ...box, position: "absolute", left: 0, top: 0, whiteSpace: "pre", borderRadius: "0.08em",
                  background: COLOR.soft, color: COLOR.ink,
                  clipPath: `inset(0 ${(1 - swept) * 100}% 0 0)`,
                }}>{word}{joined ? " " : ""}</span>
              ) : null}
            </span>
          </span>
        );
      })}
    </div>
  );
};
