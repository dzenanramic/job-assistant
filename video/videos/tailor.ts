import type { VideoSpec } from "../src/spec.ts";
import { END } from "./shared.ts";

export const tailor: VideoSpec = {
  id: "tailor",
  format: "landscape",
  take: "tailor",
  hook: { lines: ["Isti CV", "*za svaki oglas?*"], seconds: 3.0 },
  shots: [
    { from: "ask", to: "before", seconds: 2.4, caption: "Zatraži izmjene *za ovaj oglas.*" },
    { from: "before", to: "before", seconds: 3.2, caption: "Rečenica *kakva je sada.*", highlight: "before" },
    { from: "after", to: "after", seconds: 3.4, caption: "I kakva *može biti.*", highlight: "after" },
    { from: "flagged", to: "flagged", seconds: 3.4, caption: "Riječi kojih nema u CV-u *su označene.*", highlight: "flagged" },
    { from: "flagged", to: "copied", seconds: 1.4, caption: "Kopiraj *samo ono što je tačno.*" },
    { from: "copied", to: "copied", seconds: 1.0 },
  ],
  end: END,
};
