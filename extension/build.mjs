// Copies the extension, without its development files, to a new folder:
//   node build.mjs ../dist
// With --zip (npm run zip) it writes ../dist/job-assistant-<version>.zip instead.
// That needs the `zip` command.
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL(".", import.meta.url));
const zip = process.argv[2] === "--zip";
const staging = zip ? await mkdtemp(join(tmpdir(), "job-assistant-")) : null;
const out = zip ? join(staging, "extension") : process.argv[2];
if (!out || existsSync(out)) {
  console.error("Usage: node build.mjs <output folder that does not exist yet> | --zip");
  process.exit(1);
}
const skipped = [
  "node_modules",
  "tests",
  "package.json",
  "package-lock.json",
  "build.mjs",
  "vendor.mjs",
  "node-i18n.mjs",
  "privacy-page.mjs",
  "README.md",
];
await cp(source, resolve(out), {
  recursive: true,
  filter: (path) => !skipped.includes(basename(path)),
});

if (zip) {
  const manifest = JSON.parse(await readFile(join(out, "manifest.json"), "utf8"));
  const dist = fileURLToPath(new URL("../dist/", import.meta.url));
  const archive = join(dist, `job-assistant-${manifest.version}.zip`);
  await mkdir(dist, { recursive: true });
  // `zip` adds to an existing archive, which would keep deleted files.
  await rm(archive, { force: true });
  execFileSync("zip", ["-qr", archive, "."], { cwd: out });
  await rm(staging, { recursive: true, force: true });
  console.log(`Wrote ${archive}`);
} else {
  console.log(`Built ${out}`);
}
