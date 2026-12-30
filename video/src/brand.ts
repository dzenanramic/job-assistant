import { continueRender, delayRender, staticFile } from "remotion";

export const FPS = 30;

/** The panel's own blue (extension/tokens.css). `soft` is its marker over a line of the CV. */
export const COLOR = {
  blue: "#1e40af", deep: "#172f80", action: "#2563eb", white: "#ffffff", soft: "#dbeafe", paper: "#f7f8fa", ink: "#111827",
};

/** The extension's only typeface. */
export const FONT = "Instrument Sans";

const FACES: [string, string][] = [
  ["instrument-sans-latin", "U+0000-00FF, U+2000-206F, U+20AC, U+2212"],
  ["instrument-sans-latin-ext", "U+0100-02BA, U+1E00-1E9F"],
];
const waiting = delayRender("fonts");
Promise.all(FACES.map(async ([file, unicodeRange]) => {
  const face = new FontFace(FONT, `url(${staticFile(`brand/${file}.woff2`)})`, { weight: "400 600", stretch: "75% 100%", unicodeRange });
  document.fonts.add(await face.load());
})).then(() => continueRender(waiting));
