import type { FormatName } from "./format.ts";
import type { ScreenName } from "./take.ts";

/** Everything that makes one video different from another. See videos/ for examples. */
export type Shot = {
  /** Which screen: the marks below are looked up in its recording. Default: panel. */
  screen?: ScreenName;
  /** Play the recording between two named moments. The same mark twice holds a still. */
  from: string;
  to: string;
  /** Screen time. Longer than the footage: the last frame is held. Shorter: it is sped up. */
  seconds: number;
  /** Stays up until a later shot brings another one. *Stars* mark the emphasised words. */
  caption?: string;
  /** Smaller text under the caption; it stays as long as the caption does. */
  sub?: string;
  /** Move the camera close to this mark. Without it, or a highlight, the whole browser window is shown. */
  focus?: string;
  /** Dim everything except this mark's element. */
  highlight?: string;
};

export type VideoSpec = {
  id: string;
  /** Recording in public/takes, made by scenarios/<take>.ts. Left out in a text-only video. */
  take?: string;
  /** Default: portrait. */
  format?: FormatName;
  hook: { lines: string[]; seconds: number; logo?: boolean };
  /** Text-only screens, shown after the hook. */
  scenes?: { text: string; seconds: number }[];
  shots?: Shot[];
  end: { lead?: string; tagline: string; note?: string; small?: string; seconds: number };
  music?: boolean;
};
