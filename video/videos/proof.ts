import type { VideoSpec } from "../src/spec.ts";
import { END } from "./shared.ts";

export const proof: VideoSpec = {
  id: "proof",
  format: "landscape",
  take: "proof",
  hook: { lines: ["Kaže da odgovaraš.", "*A gdje to piše?*"], seconds: 3.0 },
  shots: [
    { from: "list", to: "list", seconds: 2.4, caption: "Svaki zahtjev *ima status.*" },
    { from: "list", to: "opened", seconds: 1.6, caption: "Otvori ga *i vidi dokaz.*" },
    { from: "opened", to: "opened", seconds: 1.6 },
    { from: "quote", to: "quote", seconds: 3.4, caption: "To je rečenica *iz tvog CV-a.*", highlight: "quote" },
    { from: "quote", to: "partial", seconds: 0.8, caption: "Negdje je poklapanje *samo djelomično.*" },
    { from: "partial", to: "partial", seconds: 2.2, highlight: "partial" },
    { from: "partial", to: "missing", seconds: 0.8, caption: "A negdje CV *ne kaže ništa.*" },
    { from: "missing", to: "missing", seconds: 2.2, highlight: "missing" },
  ],
  end: END,
};
