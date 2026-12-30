import type { VideoSpec } from "../src/spec.ts";
import { END } from "./shared.ts";

export const fit: VideoSpec = {
  id: "fit",
  format: "landscape",
  take: "fit",
  hook: { lines: ["Vrijedi li se", "*prijaviti?*"], seconds: 3.0 },
  shots: [
    { screen: "page", from: "ad", to: "adRead", seconds: 2.4, caption: "Otvori *oglas.*" },
    { from: "empty", to: "cv", seconds: 2.2, caption: "Dodaj CV *u PDF-u.*" },
    { from: "cv", to: "score", seconds: 2.6, caption: "Klikni *Analiziraj.*" },
    { from: "score", to: "score", seconds: 3.4, caption: "Vidi koliko *odgovaraš.*", highlight: "score" },
    { from: "score", to: "missing", seconds: 1.0, caption: "Šta *nedostaje.*" },
    { from: "missing", to: "missing", seconds: 2.2, highlight: "missing" },
    { from: "missing", to: "met", seconds: 0.9, caption: "I šta *već imaš.*" },
    { from: "met", to: "met", seconds: 2.1, highlight: "met" },
  ],
  end: END,
};
