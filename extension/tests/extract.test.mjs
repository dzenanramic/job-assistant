import assert from "node:assert/strict";
import { DEFAULT_API_URL } from "../config.js";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { boards } from "../adapters.js";
import { detectSite, extractText, UNSUPPORTED_PAGE } from "../chrome-utils.js";
import {
  ExtractError,
  LONG_JOB_CHARS,
  MAX_JOB_CHARS,
  normalizeText,
  prepareJobText,
} from "../text-utils.js";

const AD = "We need a developer who knows Python. ".repeat(10).trim();
const NAV = "Home Jobs Companies Cookie banner";
const DZOBS = { id: "dzobs", name: "Dzobs" };

const prepare = (text, mainText = "", site = DZOBS) =>
  prepareJobText({ text, mainText, site });

test("supported job pages are detected by host and path", () => {
  assert.equal(detectSite("https://www.linkedin.com/jobs/view/1").id, "linkedin");
  assert.equal(detectSite("https://dzobs.com/posao/x").id, "dzobs");
  assert.equal(detectSite("https://www.helloworld.rs/posao/x").id, "helloworld");
});

test("other pages are not detected", () => {
  for (const url of [
    undefined,
    "chrome://extensions",
    "https://example.com/?q=linkedin",
    "https://dzobs.com.example.com/posao/x",
    "https://www.linkedin.com/feed/",
    "http://dzobs.com/posao/x",
  ]) {
    assert.equal(detectSite(url), undefined, url);
  }
});

test("an unsupported page is rejected before any script is injected", async (t) => {
  globalThis.chrome = {
    tabs: { query: async () => [{ id: 1 }] },
    scripting: { executeScript: () => assert.fail("must not inject") },
  };
  t.after(() => delete globalThis.chrome);

  await assert.rejects(extractText(), {
    name: "ExtractError",
    message: UNSUPPORTED_PAGE,
  });
});

test("normalizeText does not throw for an unknown site", () => {
  for (const site of [undefined, "indeed", "toString"]) {
    assert.deepEqual(normalizeText("some page", site), {
      text: "",
      strategy: "unknown-site",
    });
  }
});

test("text between the markers is used", () => {
  const result = prepare(`${NAV} Objavi oglas ${AD} Prijavi se footer`);
  assert.equal(result.text, AD);
  assert.equal(result.strategy, "markers");
  assert.deepEqual(result.warnings, []);
});

test("a missing marker falls back to the main content with a warning", () => {
  const result = prepare(`${NAV} ${AD} footer`, AD);
  assert.equal(result.text, AD);
  assert.equal(result.strategy, "main-content");
  assert.equal(result.warnings.length, 1);
});

test("one found marker still trims when there is no main content", () => {
  const result = prepare(`${NAV} Objavi oglas ${AD}`);
  assert.equal(result.text, AD);
  assert.equal(result.strategy, "partial-markers");
  assert.equal(result.warnings.length, 1);
});

test("the whole page is never sent when nothing matches", () => {
  const page = `${NAV} ${AD}`;
  for (const mainText of ["", page]) {
    assert.throws(() => prepare(page, mainText), ExtractError);
  }
});

test("too little or far too much text is not analyzed", () => {
  const wrap = (text) => `objavi oglas ${text} prijavi se`;
  assert.throws(() => prepare(wrap("short")), /too little/);
  assert.throws(() => prepare(wrap("a".repeat(MAX_JOB_CHARS + 1))), /too much/);
});

test("unusually long text is analyzed with a warning", () => {
  const long = "a".repeat(LONG_JOB_CHARS + 1);
  const result = prepare(`objavi oglas ${long} prijavi se`);
  assert.match(result.warnings.join(" "), /Long text/);
});

test("host_permissions cover exactly the detected job hosts", () => {
  const manifest = JSON.parse(
    readFileSync(new URL("../manifest.json", import.meta.url)),
  );
  assert.ok(!manifest.permissions.includes("activeTab"));

  // One more is for the Job Assistant server.
  const server = `${DEFAULT_API_URL}/*`;
  assert.ok(manifest.host_permissions.includes(server));
  const patterns = manifest.host_permissions.filter((p) => p !== server);
  assert.deepEqual(
    patterns.sort(),
    boards
      .flatMap(({ hosts, path }) => hosts.map((host) => `https://${host}${path}*`))
      .sort(),
  );
});
