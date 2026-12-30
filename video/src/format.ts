/** Where things sit in each frame shape. Kept free of Remotion so the scripts can read it too. */
export type FormatName = "portrait" | "landscape";

export type Format = {
  width: number; height: number;
  /** Text stays inside this margin. */
  safe: { top: number; bottom: number; side: number };
  /** The room the browser window is shown in. */
  stage: { left: number; top: number; width: number; height: number };
  caption: { left: number; top: number; width: number; height: number; size: number; sub: number };
  pointer: number;
  /** Opening, text-only and closing screens. */
  hook: { size: number; logo: number; centred: boolean };
  scene: number;
  end: { logo: number; name: number; tagline: number; sub: number; note: number; small: number; gap: number };
};

export const FORMATS: Record<FormatName, Format> = {
  // Clear of the TikTok, Reels and Shorts buttons, captions and headers.
  portrait: {
    width: 1080, height: 1920,
    safe: { top: 220, bottom: 340, side: 100 },
    stage: { left: 100, top: 450, width: 880, height: 1130 },
    caption: { left: 100, top: 220, width: 880, height: 200, size: 82, sub: 40 },
    pointer: 74,
    hook: { size: 124, logo: 172, centred: false },
    scene: 104,
    end: { logo: 220, name: 120, tagline: 72, sub: 44, note: 54, small: 30, gap: 1 },
  },
  // The extension is for desktop Chrome: captions above, the browser window below.
  landscape: {
    width: 1920, height: 1080,
    safe: { top: 80, bottom: 80, side: 80 },
    stage: { left: 80, top: 214, width: 1760, height: 786 },
    caption: { left: 80, top: 80, width: 1760, height: 120, size: 60, sub: 30 },
    pointer: 56,
    hook: { size: 124, logo: 140, centred: true },
    scene: 92,
    end: { logo: 160, name: 120, tagline: 64, sub: 38, note: 48, small: 24, gap: 0.6 },
  },
};
