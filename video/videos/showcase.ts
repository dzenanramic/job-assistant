import type { VideoSpec } from "../src/spec.ts";
import { END } from "./shared.ts";

export const showcase: VideoSpec = {
  id: "showcase",
  take: "showcase",
  format: "landscape",
  hook: { lines: ["Tvoj CV i oglas,", "*jedno pored drugog.*"], seconds: 3.4, logo: true },
  shots: [
    { from: "empty", to: "idle", seconds: 4.0, caption: "Proširenje za Chrome, *pored oglasa.*", sub: "Radi na LinkedInu, Dzobsu i HelloWorldu." },
    { from: "idle", to: "waiting", seconds: 2.6, caption: "Dodaj CV i klikni *Analiziraj.*" },
    { from: "waiting", to: "score", seconds: 1.0, caption: "Koliko odgovaraš *i zašto.*" },
    { from: "score", to: "score", seconds: 2.6, highlight: "score" },
    { from: "score", to: "missing", seconds: 1.0, caption: "Šta *nedostaje.*" },
    { from: "missing", to: "missing", seconds: 2.4, highlight: "missing" },
    { from: "missing", to: "quote", seconds: 1.2, caption: "Dokaz je rečenica *iz tvog CV-a.*" },
    { from: "quote", to: "quote", seconds: 2.4, highlight: "quote" },
    { from: "quote", to: "edits", seconds: 1.4, caption: "Prijedlozi *za CV.*", sub: "Riječi kojih nema u CV-u su označene." },
    { from: "edits", to: "edits", seconds: 3.0 },
    { from: "edits", to: "letter", seconds: 1.4, caption: "Nacrt *motivacionog pisma.*" },
    { from: "letter", to: "letter", seconds: 2.6 },
    { from: "letter", to: "jobs", seconds: 1.4, caption: "I prijave *na jednom mjestu.*" },
    { from: "jobs", to: "jobs", seconds: 2.2 },
  ],
  end: { ...END, seconds: 4.4 },
};
