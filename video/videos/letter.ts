import type { VideoSpec } from "../src/spec.ts";
import { END } from "./shared.ts";

export const letter: VideoSpec = {
  id: "letter",
  format: "landscape",
  take: "letter",
  hook: { lines: ["Motivaciono pismo.", "*Odakle početi?*"], seconds: 3.0 },
  shots: [
    { from: "start", to: "chosen", seconds: 2.4, caption: "Izaberi ton *i dužinu.*" },
    { from: "chosen", to: "draft", seconds: 2.6, caption: "Nacrt nastaje iz *CV-a i oglasa.*" },
    { from: "draft", to: "placeholder", focus: "draft", seconds: 1.0, caption: "Ono što samo ti znaš *ostaje za popunu.*" },
    { from: "placeholder", to: "placeholder", focus: "placeholder", seconds: 2.0 },
    { from: "placeholder", to: "filled", focus: "filled", seconds: 3.4, caption: "Dopuni ga *svojim riječima.*" },
    { from: "filled", to: "copied", seconds: 2.2, caption: "Kopiraj *i pošalji.*" },
  ],
  end: END,
};
