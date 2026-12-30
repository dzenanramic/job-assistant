import type { VideoSpec } from "../src/spec.ts";
import { END } from "./shared.ts";

export const comingSoon: VideoSpec = {
  id: "coming-soon",
  format: "landscape",
  hook: { lines: ["Koliko tvoj CV", "*odgovara oglasu?*"], seconds: 3.0 },
  scenes: [
    { text: "Oglas traži *deset stvari.*", seconds: 2.4 },
    { text: "Koje već *imaš u CV-u?*", seconds: 2.4 },
    { text: "Koje *nedostaju?*", seconds: 2.2 },
    { text: "Job Assistant ih *poredi za tebe.*", seconds: 2.8 },
  ],
  end: { tagline: END.tagline, note: "Uskoro.", seconds: 3.2 },
};
