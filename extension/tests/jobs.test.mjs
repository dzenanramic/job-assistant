import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { extractText, jobFromTab } from "../chrome-utils.js";
import {
  MAX_RESULTS,
  clearResults,
  findResult,
  hashCv,
  resultsEpoch,
  saveResult,
} from "../results.js";

const job = (url, title) => jobFromTab({ id: 1, url, title });
const LINKEDIN = "https://www.linkedin.com/jobs";

test("one LinkedIn ad has one key under its different addresses", () => {
  for (const url of [
    `${LINKEDIN}/view/42/`,
    `${LINKEDIN}/view/python-developer-at-acme-42?trk=x`,
    `${LINKEDIN}/search/?keywords=python&currentJobId=42`,
    `${LINKEDIN}/collections/recommended/?currentJobId=42`,
  ]) {
    assert.equal(job(url).key, "linkedin:42", url);
  }
  assert.equal(job(`${LINKEDIN}/search/?currentJobId=43`).key, "linkedin:43");
});

test("other keys ignore tracking, fragments, www and trailing slashes", () => {
  const key = job("https://dzobs.com/posao/dev/1").key;
  assert.equal(job("https://www.dzobs.com/posao/dev/1/?utm_source=a#x").key, key);
  assert.notEqual(job("https://dzobs.com/posao/dev/2").key, key);
  assert.notEqual(job("https://dzobs.com/posao/dev/1?id=2").key, key);
  assert.equal(job("https://example.com/posao/dev/1"), undefined);
});

test("a search page's title is not used as the job title", () => {
  assert.equal(
    job(`${LINKEDIN}/view/42/`, "(3) Developer | Acme | LinkedIn").title,
    "Developer | Acme",
  );
  assert.equal(
    job(`${LINKEDIN}/search/?currentJobId=42`, "python Jobs | LinkedIn").title,
    "LinkedIn job 42",
  );
});

test("text is discarded if the tab moved to another ad while being read", async (t) => {
  const tab = { id: 1, url: `${LINKEDIN}/search/?currentJobId=1` };
  globalThis.chrome = {
    scripting: { executeScript: async () => [{ result: { text: "" } }] },
    tabs: {
      get: async () => ({ ...tab, url: `${LINKEDIN}/search/?currentJobId=2` }),
    },
  };
  t.after(() => delete globalThis.chrome);

  await assert.rejects(extractText(tab), /page changed/);
});

let data;
beforeEach(() => {
  data = {};
  globalThis.chrome = {
    storage: {
      session: {
        get: async (key) => structuredClone({ [key]: data[key] }),
        set: async (values) => Object.assign(data, structuredClone(values)),
        remove: async (key) => delete data[key],
      },
    },
  };
});

const save = async (jobKey, cvHash, result = 1) =>
  saveResult({ jobKey, cvHash, result }, await resultsEpoch());

test("a result is found by job and CV, and marked outdated for another CV", async () => {
  await save("a", "cv1", "one");

  assert.equal((await findResult("a", "cv1")).outdated, false);
  assert.equal((await findResult("a", "cv2")).outdated, true);
  assert.equal(await findResult("b", "cv1"), undefined);

  await save("a", "cv2", "two");
  assert.equal((await findResult("a", "cv1")).result, "one");
  assert.equal((await findResult("a", "cv2")).result, "two");
});

test("the oldest results are dropped beyond the limit", async () => {
  for (let i = 0; i <= MAX_RESULTS; i++) await save(`job${i}`, "cv");

  assert.equal(data.results.length, MAX_RESULTS);
  assert.equal(await findResult("job0", "cv"), undefined);
  assert.ok(await findResult(`job${MAX_RESULTS}`, "cv"));
});

test("an analysis that outlives a clear is not stored", async () => {
  await save("a", "cv");
  const epoch = await resultsEpoch();
  await clearResults();
  await saveResult({ jobKey: "b", cvHash: "cv", result: 1 }, epoch);

  assert.equal(await findResult("a", "cv"), undefined);
  assert.equal(await findResult("b", "cv"), undefined);
});

test("the CV hash follows the text", async () => {
  assert.equal(await hashCv("a"), await hashCv("a"));
  assert.notEqual(await hashCv("a"), await hashCv("b"));
});
