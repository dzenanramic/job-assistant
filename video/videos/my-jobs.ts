import type { VideoSpec } from "../src/spec.ts";
import { END } from "./shared.ts";

export const myJobs: VideoSpec = {
  id: "my-jobs",
  format: "landscape",
  take: "my-jobs",
  hook: { lines: ["Deset prijava.", "*Gdje je koja?*"], seconds: 3.0 },
  shots: [
    { from: "unsaved", to: "saved", seconds: 2.4, caption: "Sačuvaj oglas *jednim klikom.*" },
    { from: "saved", to: "list", seconds: 1.2, caption: "Svi su *na jednom mjestu.*" },
    { from: "list", to: "list", focus: "list", seconds: 2.0 },
    { from: "open", to: "interview", focus: "interview", seconds: 3.0, caption: "Promijeni status *kad se firma javi.*" },
    { from: "interview", to: "sorted", seconds: 1.4, caption: "Poredaj ih *po ocjeni.*" },
    { from: "sorted", to: "sorted", focus: "sorted", seconds: 1.4 },
    { from: "sorted", to: "noted", focus: "noted", seconds: 2.8, caption: "Dodaj *bilješku.*" },
  ],
  end: END,
};
