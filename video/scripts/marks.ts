/** npm run marks -- <take>   One picture per screen: the frame at every named moment, with its rectangle. */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Take } from "../src/take.ts";

const id = process.argv[2]!;
const root = path.resolve(import.meta.dirname, "..");
mkdirSync(path.join(root, ".cache"), { recursive: true });
for (const screen of ["panel", "page"]) {
  const dir = path.join(root, "public/takes", id, screen);
  if (!existsSync(dir)) continue;
  const take: Take = JSON.parse(readFileSync(path.join(dir, "take.json"), "utf8"));
  const scale = 1 / take.viewport.width * 400;
  const marks = Object.entries(take.marks);
  const inputs = marks.flatMap(([, m]) => ["-i", path.join(dir, (take.frames.findLast((f) => f.t <= m.t) ?? take.frames[0]!).file)]);
  const chains = marks.map(([name, m], i) => {
    const r = m.rect;
    const box = r ? `,drawbox=x=${r.x * scale}:y=${r.y * scale}:w=${r.width * scale}:h=${r.height * scale}:color=magenta:t=2` : "";
    return `[${i}:v]scale=400:-2${box},drawtext=text='${name}':x=6:y=h-24:fontsize=18:fontcolor=white:box=1:boxcolor=black[v${i}]`;
  });
  const cols = 6;
  const layout = marks.map((_, i) => `${(i % cols) * 406}_${Math.floor(i / cols)}*h0`.replace(/(\d+)\*h0/, (_, n) => String(Number(n) * (Math.round((take.viewport.height * scale) / 2) * 2 + 6))));
  const out = path.join(root, ".cache", `${id}-${screen}.png`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...inputs, "-filter_complex",
    `${chains.join(";")};${marks.map((_, i) => `[v${i}]`).join("")}xstack=inputs=${marks.length}:layout=${layout.join("|")}:fill=red`, "-frames:v", "1", out]);
  console.log(out);
}
