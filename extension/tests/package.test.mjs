import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const json = (path) => JSON.parse(read(path));

test("lib/ is an unmodified copy of the pinned pdf.js", () => {
  const pinned = json("package.json").devDependencies["pdfjs-dist"];
  assert.equal(json("node_modules/pdfjs-dist/package.json").version, pinned);
  assert.ok(read("lib/README.md").includes(pinned), "lib/README.md names another version");
  for (const file of ["pdf.mjs", "pdf.worker.mjs"]) {
    assert.ok(
      read(`lib/${file}`).equals(read(`node_modules/pdfjs-dist/build/${file}`)),
      `lib/${file} differs from the package; run npm run vendor`,
    );
  }
});

test("the manifest version matches package.json and its icons exist", () => {
  const manifest = json("manifest.json");
  assert.equal(manifest.version, json("package.json").version);
  const icons = { ...manifest.icons, ...manifest.action.default_icon };
  for (const [size, path] of Object.entries(icons)) {
    assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), path);
    // A PNG stores its width and height at bytes 16-23.
    const png = read(path);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [+size, +size], path);
  }
});
