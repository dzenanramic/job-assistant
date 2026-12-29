import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { sendTextToApi } from "../api.js";
import {
  LANGUAGES,
  defaultLanguage,
  getLanguage,
  saveLanguage,
} from "../language.js";
import { flagLabel } from "../requirements.js";
import { emptyLocal, signedIn } from "./signed-in.mjs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const locales = readdirSync(new URL("_locales/", root));
const messages = (locale) =>
  JSON.parse(read(`_locales/${locale}/messages.json`));
const placeholders = (text) => (text.match(/\$\d/g) ?? []).sort();

test("every locale has every message, with the same placeholders", () => {
  const { default_locale } = JSON.parse(read("manifest.json"));
  const base = messages(default_locale);
  for (const locale of locales) {
    const other = messages(locale);
    assert.deepEqual(Object.keys(other), Object.keys(base), locale);
    for (const [key, { message }] of Object.entries(other)) {
      assert.ok(message, `${locale} ${key}`);
      assert.deepEqual(
        placeholders(message),
        placeholders(base[key].message),
        `${locale} ${key}`,
      );
    }
  }
});

test("every message the pages and scripts name exists", () => {
  const keys = new Set(Object.keys(messages("en")));
  const patterns = [
    /\bt\(\s*"(\w+)"/g,
    /data-i18n(?:-label)?="(\w+)"/g,
    /__MSG_(\w+)__/g,
    /"((?:err|req|flag)[A-Z]\w*)"/g,
  ];
  const files = readdirSync(root).filter((name) =>
    /\.(js|html|json)$/.test(name),
  );
  for (const file of files) {
    for (const pattern of patterns) {
      for (const [, key] of read(file).matchAll(pattern)) {
        assert.ok(keys.has(key), `${file}: ${key}`);
      }
    }
  }
});

test("the pages hold no text of their own", () => {
  // Names of companies and of the languages themselves are not translated.
  const names = /TypeSafe|DeepSeek|Polar|English|Bosanski|Hrvatski|Srpski/g;
  for (const page of ["popup.html", "privacy.html"]) {
    const text = read(page)
      .replace(/<!--[\s\S]*?-->|<style>[\s\S]*?<\/style>/g, "")
      .replace(/<[^>]*>/g, " ")
      .replace(names, "");
    assert.doesNotMatch(text, /\p{L}/u, page);
  }
});

test("the default language follows the browser's", () => {
  assert.equal(defaultLanguage("bs-BA"), "bs");
  assert.equal(defaultLanguage("hr"), "hr");
  assert.equal(defaultLanguage("sr-Latn-RS"), "sr");
  assert.equal(defaultLanguage("de-DE"), "en");
  assert.equal(defaultLanguage(undefined), "en");
});

test("the choice is stored on disk and wins over the browser's", async () => {
  const data = {};
  globalThis.chrome = {
    storage: {
      local: {
        get: async (key) => ({ [key]: data[key] }),
        set: async (items) => Object.assign(data, items),
      },
    },
  };
  assert.equal(await getLanguage("hr-HR"), "hr");
  await saveLanguage("bs");
  assert.equal(await getLanguage("hr-HR"), "bs");
  data.language = "xx";
  assert.equal(await getLanguage("de"), "en");
});

test("the offered languages are the ones in the panel", () => {
  const offered = [...read("popup.html").matchAll(/option value="(\w\w)"/g)];
  assert.deepEqual(
    offered.map(([, code]) => code),
    LANGUAGES,
  );
});

test("the language is sent, and known error codes are worded here", async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => (globalThis.fetch = realFetch));
  globalThis.chrome = {
    storage: { local: emptyLocal, session: signedIn, sync: { get: async () => ({}) } },
    permissions: { contains: async () => true },
  };
  let sent;
  globalThis.fetch = async (url, { body }) => {
    sent = JSON.parse(body);
    const error = { code: "UPSTREAM_TIMEOUT", message: "server wording" };
    return new Response(JSON.stringify({ error }), { status: 504 });
  };

  await assert.rejects(
    sendTextToApi("job", "cv", { language: "bs" }),
    /took too long/,
  );
  assert.equal(sent.language, "bs");
});

test("unknown flags are shown as they are", () => {
  assert.match(flagLabel("possible_prompt_injection"), /prompt injection/);
  assert.equal(flagLabel("toString"), "toString");
});
