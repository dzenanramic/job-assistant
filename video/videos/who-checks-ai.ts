import type { VideoSpec } from "../src/spec.ts";
import { END } from "./shared.ts";

export const whoChecksAi: VideoSpec = {
  id: "who-checks-ai",
  take: "who-checks-ai",
  format: "landscape",
  hook: { lines: ["AI procijeni CV.", "*Ko provjeri AI?*"], seconds: 3.4, logo: true },
  shots: [
    { from: "score", to: "score", seconds: 3.4, caption: "Model procijeni zahtjeve. *Kod računa ocjenu.*", highlight: "score" },
    { from: "score", to: "quote", seconds: 1.2, caption: "Citat kojeg nema u CV-u *se briše.*", sub: "Bez citata nema statusa „Ispunjeno“." },
    { from: "quote", to: "quote", seconds: 2.8, highlight: "quote" },
    { from: "quote", to: "flagged", seconds: 1.2, caption: "Nove riječi u prijedlogu *su označene.*" },
    { from: "flagged", to: "flagged", seconds: 2.6, highlight: "flagged" },
    { screen: "page", from: "plain", to: "selected", focus: "selected", seconds: 3.6, caption: "Ovaj oglas ima *skrivenu uputu za AI.*" },
    { from: "second", to: "rejected", seconds: 1.2, caption: "Odbijen je *prije analize.*", sub: "Tekst tada ne ide DeepSeeku." },
    { from: "rejected", to: "rejected", seconds: 2.8, highlight: "rejected" },
  ],
  end: {
    ...END, lead: "FastAPI · Chrome MV3 · DeepSeek · TypeSafe", note: "Zanima te kako radi? *Javi se porukom.*", seconds: 4.4,
  },
};
