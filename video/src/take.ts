/** What a recording leaves behind for the edit: frames, pointer path and named moments. One per screen. */
export type ScreenName = "panel" | "page";
/** The two halves of the browser window (recorder/devices.ts). */
export type Device = "panel" | "page";
export type Rect = { x: number; y: number; width: number; height: number };
export type Take = {
  device: Device;
  viewport: { width: number; height: number };
  /** Milliseconds from the start of the take (shared by both screens) at which each frame appeared. */
  frames: { t: number; file: string }[];
  pointer: { t: number; x: number; y: number }[];
  clicks: number[];
  /** While typing the pointer is hidden, as desktops do. */
  typing: { from: number; to: number }[];
  /** The ad tab's title and path, by the moment it was loaded. */
  visits?: { t: number; title: string; path: string }[];
  marks: Record<string, { t: number; rect: Rect | null }>;
};
export type Takes = Partial<Record<ScreenName, Take>>;
