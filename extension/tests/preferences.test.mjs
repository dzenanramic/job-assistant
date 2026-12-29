import assert from "node:assert/strict";
import { test } from "node:test";
import { sendTextToApi } from "../api.js";
import { saveJob } from "../jobs.js";
import {
  checkLine,
  checkPreferences,
  hasPreferences,
  isDealBreakerConflict,
  normalizePreferences,
} from "../preferences.js";
import { renderPreferences } from "../render.js";
import { signedIn } from "./signed-in.mjs";

const wanted = (changes) => normalizePreferences(changes);
const salaryWanted = (changes) =>
  wanted({
    salary: {
      min: 3000,
      currency: "EUR",
      period: "month",
      basis: "gross",
      ...changes,
    },
  });
const salary = (changes) => ({
  min: 2000,
  max: 2500,
  currency: "EUR",
  period: "month",
  basis: "gross",
  quote: "2000 - 2500 EUR gross a month",
  ...changes,
});
const one = (preferences, facts) => checkPreferences(preferences, facts)[0];

test("nothing set, or nonsense stored, means no preferences", () => {
  for (const stored of [
    undefined,
    {},
    { salary: { min: -1 }, workModel: { values: ["moon"], dealBreaker: true } },
  ]) {
    assert.equal(hasPreferences(wanted(stored)), false);
    assert.deepEqual(checkPreferences(wanted(stored), {}), []);
  }
});

test("what the ad does not state is never a conflict or a match", () => {
  const all = wanted({
    workModel: { values: ["remote"], dealBreaker: true },
    locations: { values: ["Sarajevo"], dealBreaker: true },
    salary: { min: 1000 },
    seniority: { values: ["senior"] },
    contract: { values: ["permanent"] },
    languages: { values: ["en"] },
  });

  const checks = checkPreferences(all, { locations: [], languages: [] });

  assert.equal(checks.length, 6);
  for (const check of checks) {
    assert.equal(check.status, "not_stated");
    assert.deepEqual(check.quotes, []);
  }
});

test("deal-breakers come first, with the quote that triggered them", () => {
  const checks = checkPreferences(
    wanted({
      workModel: { values: ["remote"] },
      contract: { values: ["permanent"], dealBreaker: true },
    }),
    {
      work_model: { values: ["on_site"], quote: "On site only" },
      contract: { values: ["fixed_term"], quote: "6 month contract" },
    },
  );

  assert.deepEqual(
    checks.map((check) => [check.kind, isDealBreakerConflict(check)]),
    [
      ["contract", true],
      ["workModel", false],
    ],
  );
  assert.equal(
    checkLine(checks[0]),
    "Conflict · Deal-breaker: Contract type: Fixed-term. From the ad: “6 month contract”",
  );
});

test("locations ignore case and accents, and remote work is not a conflict", () => {
  const places = [{ name: "Niš", aliases: ["Nis", "Serbia"], quote: "Niš" }];
  const check = (values, facts = {}) =>
    one(wanted({ locations: { values } }), { locations: places, ...facts });
  const remote = { work_model: { values: ["remote"], quote: "Remote" } };

  assert.equal(check(["nis"]).status, "match");
  assert.equal(check(["serbia"]).status, "match");
  assert.equal(check(["Zagreb"]).status, "conflict");
  assert.equal(check(["Zagreb"], remote).status, "unclear");
});

test("a required language the user did not list is a conflict", () => {
  const preferences = wanted({ languages: { values: ["en"] } });
  const check = one(preferences, {
    languages: [
      { code: "en", quote: "English is required" },
      { code: "de", quote: "German is required" },
    ],
  });

  assert.equal(check.status, "conflict");
  assert.equal(check.detail, "German");
  assert.deepEqual(check.quotes, ["German is required"]);
});

test("salaries are compared only on the same terms", () => {
  for (const [preferences, ad] of [
    [salaryWanted(), salary({ currency: "USD" })],
    [salaryWanted(), salary({ currency: null })],
    [salaryWanted(), salary({ period: "year" })],
    [salaryWanted(), salary({ period: null })],
    [salaryWanted(), salary({ basis: "net" })],
    [salaryWanted(), salary({ basis: null })],
    [salaryWanted({ basis: "" }), salary()],
  ]) {
    const check = one(preferences, { salary: ad });
    assert.equal(check.status, "unclear", JSON.stringify(ad));
    assert.match(check.note, /^Not compared/);
  }
});

test("a comparable salary below the minimum is a conflict", () => {
  const status = (changes) =>
    one(salaryWanted(), { salary: salary(changes) }).status;

  assert.equal(status(), "conflict");
  assert.equal(status({ min: null, max: 2999 }), "conflict");
  assert.equal(status({ min: 3000, max: 4000 }), "match");
  assert.equal(status({ min: 3500, max: null }), "match");
  assert.equal(status({ min: 2500, max: 3500 }), "unclear");
  assert.equal(status({ min: 2000, max: null }), "unclear");
  assert.equal(status({ min: null, max: 5000 }), "unclear");
});

const fakeElement = () => ({
  children: [],
  ownerDocument: { createElement: fakeElement },
  replaceChildren(...nodes) {
    this.children = nodes;
  },
  set innerHTML(_value) {
    throw new Error("innerHTML must not be used for page text");
  },
});
const elements = () =>
  Object.fromEntries(
    [
      "dealBreakersTitle",
      "dealBreakers",
      "preferencesTitle",
      "preferencesNote",
      "preferences",
    ].map((name) => [name, fakeElement()]),
  );

test("conflicting deal-breakers are listed apart, as text", () => {
  const shown = elements();
  const quote = "<img src=x onerror=alert(1)>";
  renderPreferences(
    shown,
    wanted({ workModel: { values: ["remote"], dealBreaker: true } }),
    { facts: { work_model: { values: ["on_site"], quote } } },
  );

  assert.equal(shown.dealBreakersTitle.hidden, false);
  assert.equal(shown.preferencesTitle.hidden, true);
  const [li] = shown.dealBreakers.children;
  assert.equal(li.children.at(-1).textContent, `From the ad: “${quote}”`);
});

test("without facts nothing is claimed, and without preferences nothing shows", () => {
  const shown = elements();
  const preferences = wanted({ workModel: { values: ["remote"] } });

  renderPreferences(shown, preferences, {});
  assert.equal(shown.preferencesNote.hidden, false);
  assert.deepEqual(shown.preferences.children, []);

  renderPreferences(shown, wanted(), {});
  assert.equal(shown.preferencesTitle.hidden, true);
  assert.equal(shown.preferencesNote.hidden, true);
});

test("only a flag is sent, never the preferences", async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => (globalThis.fetch = realFetch));
  globalThis.chrome = {
    storage: { session: signedIn, sync: { get: async () => ({}) } },
    permissions: { contains: async () => true },
  };
  const sent = [];
  globalThis.fetch = async (url, { body }) => {
    sent.push(JSON.parse(body));
    return new Response(
      JSON.stringify({ score: 1, strengths: [], gaps: [], suggestions: [] }),
    );
  };

  await sendTextToApi("job", "cv");
  await sendTextToApi("job", "cv", { jobFacts: true });

  assert.deepEqual(sent, [
    { text: "job", cvText: "cv" },
    { text: "job", cvText: "cv", job_facts: true },
  ]);
});

test("a saved job keeps the facts of its analysis", async () => {
  const data = {};
  globalThis.chrome = {
    storage: {
      local: {
        get: async (key) => ({ [key]: data[key] }),
        set: async (values) => Object.assign(data, values),
      },
    },
  };
  const facts = { locations: [], languages: [] };
  const result = { score: 1, strengths: [], gaps: [], suggestions: [] };

  const saved = await saveJob({ key: "a", title: "a", result: { ...result, facts } });
  const older = await saveJob({ key: "b", title: "b", result });

  assert.deepEqual(saved.analysis.facts, facts);
  assert.ok(!("facts" in older.analysis));
});
