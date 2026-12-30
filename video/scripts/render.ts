/**
 * npm run render -- [video ...]            out/<video>.mp4, then the checks; all videos when none is named
 * npm run render -- --draft [video ...]    a small, quick copy in .cache/draft/ to judge timing and framing
 */
import { execFile, execFileSync } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { videos } from "../videos/index.ts";

const cwd = path.resolve(import.meta.dirname, "..");
const run = (command: string, ...args: string[]) => execFileSync(command, args, { cwd, stdio: "inherit" });
const args = process.argv.slice(2);
const draft = args.includes("--draft");
const named = args.filter((a) => a !== "--draft");
const unknown = named.filter((id) => !videos.some((v) => v.id === id));
if (unknown.length) throw new Error(`Not in videos/index.ts: ${unknown.join(", ")}`);
const ids = named.length ? named : videos.map((v) => v.id);

run("node", "scripts/assets.ts");
// Bundled once for all videos: bundling copies every recording, which is slow to repeat.
run("npx", "remotion", "bundle", "src/index.ts", "--out-dir=.cache/bundle", "--log=error");
const queue = [...ids];
async function lane() {
  for (let id; (id = queue.shift()); ) {
    await promisify(execFile)("npx", ["remotion", "render", ".cache/bundle", id, draft ? `.cache/draft/${id}.mp4` : `out/${id}.mp4`, "--codec=h264",
      ...(draft ? ["--scale=0.35", "--crf=26"] : ["--crf=17", "--jpeg-quality=95"]),
      "--image-format=jpeg", "--color-space=bt709", "--audio-bitrate=192k", "--concurrency=3", "--log=error"], { cwd });
    console.log(`rendered ${id}`);
  }
}
await Promise.all([lane(), lane()]); // two at a time, three browser tabs each
if (!draft) run("node", "scripts/check.ts", ...ids);
