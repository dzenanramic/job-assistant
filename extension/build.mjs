// Copies the extension to a new folder with another default server:
//   JOB_ASSISTANT_API_URL=https://jobs.example.com node build.mjs ../dist
// With --zip (npm run zip) it writes ../dist/job-assistant-<version>.zip instead.
// That needs the `zip` command.
// Gives server.js its messages, so it has to stay first.
import "./node-i18n.mjs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { DEFAULT_API_URL } from "./config.js";
import { normalizeApiUrl, originPattern } from "./server.js";

const source = fileURLToPath(new URL(".", import.meta.url));
const zip = process.argv[2] === "--zip";
const staging = zip ? await mkdtemp(join(tmpdir(), "job-assistant-")) : null;
const out = zip ? join(staging, "extension") : process.argv[2];
if (!out || existsSync(out)) {
  console.error("Usage: node build.mjs <output folder that does not exist yet> | --zip");
  process.exit(1);
}
const apiUrl = normalizeApiUrl(
  process.env.JOB_ASSISTANT_API_URL || DEFAULT_API_URL,
);

const skipped = [
  "node_modules",
  "tests",
  "package.json",
  "package-lock.json",
  "build.mjs",
  "vendor.mjs",
  "node-i18n.mjs",
  "README.md",
];
await cp(source, resolve(out), {
  recursive: true,
  filter: (path) => !skipped.includes(basename(path)),
});

await writeFile(
  join(out, "config.js"),
  `export const DEFAULT_API_URL = ${JSON.stringify(apiUrl)};\n`,
);

// The default server's permission is granted at install, so no setup is needed.
const manifest = JSON.parse(await readFile(join(out, "manifest.json"), "utf8"));
manifest.host_permissions = manifest.host_permissions.map((pattern) =>
  pattern === originPattern(DEFAULT_API_URL) ? originPattern(apiUrl) : pattern,
);
await writeFile(
  join(out, "manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);
if (zip) {
  const dist = fileURLToPath(new URL("../dist/", import.meta.url));
  const archive = join(dist, `job-assistant-${manifest.version}.zip`);
  await mkdir(dist, { recursive: true });
  // `zip` adds to an existing archive, which would keep deleted files.
  await rm(archive, { force: true });
  execFileSync("zip", ["-qr", archive, "."], { cwd: out });
  await rm(staging, { recursive: true, force: true });
  console.log(`Wrote ${archive} with the default server ${apiUrl}`);
} else {
  console.log(`Built ${out} with the default server ${apiUrl}`);
}
