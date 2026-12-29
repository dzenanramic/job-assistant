import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const dir = new URL("../public/", import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), "utf8");

test("the CSP allows the configured backend and nothing else", () => {
  const html = read("index.html");
  const apiUrl = html.match(/name="api-url" content="([^"]+)"/)[1];

  assert.equal(html.match(/connect-src (http[^;"]+);/)[1], apiUrl);
});

test("no file parses HTML from strings or stores anything in the browser", () => {
  const banned = /innerHTML|outerHTML|insertAdjacentHTML|localStorage|sessionStorage|indexedDB|document\.cookie/;

  for (const name of readdirSync(dir).filter((name) => /\.\w+$/.test(name))) {
    assert.doesNotMatch(read(name), banned, name);
  }
});

test("the styles shared with the extension are the same in both", () => {
  for (const name of [
    "tokens.css",
    "fonts/instrument-sans-latin.woff2",
    "fonts/instrument-sans-latin-ext.woff2",
  ]) {
    const extension = readFileSync(new URL(`../../extension/${name}`, import.meta.url));
    assert.ok(readFileSync(new URL(name, dir)).equals(extension), `copy extension/${name}`);
  }
});
