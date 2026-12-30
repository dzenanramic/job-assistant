/** npm run check -- [video ...]   Checks the MP4 and draws a contact sheet with the safe area. */
import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import { FORMATS } from "../src/format.ts";
import { videos } from "../videos/index.ts";

const cwd = path.resolve(import.meta.dirname, "..");
const ids = process.argv.slice(2);
let failed = false;
for (const id of ids.length ? ids : videos.map((v) => v.id)) {
  const file = `out/${id}.mp4`;
  const { width, height, safe } = FORMATS[videos.find((s) => s.id === id)?.format ?? "portrait"];
  const [shortest, longest] = id.startsWith("showcase") ? [35, 40] : [15, 45];
  const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file], { cwd, encoding: "utf8" }));
  const v = info.streams.find((s: any) => s.codec_type === "video"), a = info.streams.find((s: any) => s.codec_type === "audio");
  const seconds = Number(info.format.duration);
  const sound = spawnSync("ffmpeg", ["-hide_banner", "-i", file, "-af", "ebur128=peak=true", "-vn", "-f", "null", "-"], { cwd, encoding: "utf8" }).stderr;
  const last = (pattern: RegExp) => Number([...sound.matchAll(pattern)].at(-1)?.[1]);
  const loud = last(/I:\s+(-?[\d.]+) LUFS/g), peak = last(/Peak:\s+(-?[\d.]+) dBFS/g);
  const checks: [string, boolean][] = [
    [`${v.width}x${v.height}`, v.width === width && v.height === height],
    [`${v.r_frame_rate} fps`, v.r_frame_rate === "30/1"],
    [`${v.codec_name} ${v.pix_fmt}`, v.codec_name === "h264" && /^yuvj?420p$/.test(v.pix_fmt)],
    [`${seconds.toFixed(1)} s`, seconds >= shortest! && seconds <= longest!],
    [`audio ${a?.codec_name} ${loud} LUFS, peak ${peak} dB`, !!a && loud > -20 && loud < -12 && peak <= -1],
    [`${(info.format.size / 1e6).toFixed(1)} MB`, info.format.size < 250e6],
  ];
  console.log(`${file}\n${checks.map(([text, ok]) => `  ${ok ? "ok  " : "FAIL"} ${text}`).join("\n")}`);
  failed ||= checks.some(([, ok]) => !ok);
  // Red lines: anything outside may sit under the platforms' own buttons and text.
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", file, "-frames:v", "1", "-vf",
    `fps=${16 / seconds},drawbox=x=${safe.side}:y=${safe.top}:w=${width - 2 * safe.side}:h=${height - safe.top - safe.bottom}:color=red@0.7:t=4,` +
      (width > height ? "scale=480:-1,tile=4x4:padding=6" : "scale=270:-1,tile=8x2:padding=6"), `out/${id}.sheet.png`], { cwd });
  console.log(`  look at out/${id}.sheet.png`);
}
process.exit(failed ? 1 : 0);
