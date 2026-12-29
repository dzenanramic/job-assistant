import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { jobFromTab } from "../chrome-utils.js";
import { csvCell, toCsv } from "../csv.js";
import {
  STATUSES,
  deleteAllJobs,
  deleteJob,
  getJob,
  listJobs,
  migrate,
  saveJob,
  selectJobs,
  updateJob,
} from "../jobs.js";

let data;
let full;
beforeEach(() => {
  data = {};
  full = false;
  globalThis.chrome = {
    storage: {
      local: {
        get: async (key) =>
          structuredClone(key === null ? data : { [key]: data[key] }),
        set: async (values) => {
          if (full) throw new Error("QUOTA_BYTES quota exceeded");
          Object.assign(data, structuredClone(values));
        },
        remove: async (keys) => {
          for (const key of [keys].flat()) delete data[key];
        },
      },
    },
  };
});

const result = { score: 70, strengths: ["a"], gaps: [], suggestions: [] };
const save = (key, extra = {}) =>
  saveJob({
    key,
    title: key,
    site: "dzobs",
    url: "https://dzobs.com/posao/a",
    description: "text",
    result,
    ...extra,
  });

test("tracking links to one ad give one key and a clean address", () => {
  const plain = jobFromTab({ url: "https://dzobs.com/posao/dev/1" });
  const tracked = jobFromTab({
    url: "https://dzobs.com/posao/dev/1/?utm_source=x&mc_cid=2&msclkid=3#top",
  });
  assert.equal(tracked.key, plain.key);
  assert.equal(tracked.url, "https://dzobs.com/posao/dev/1/");
  assert.equal(
    jobFromTab({
      url: "https://www.linkedin.com/jobs/search/?currentJobId=9&trk=a",
    }).url,
    "https://www.linkedin.com/jobs/view/9/",
  );
});

test("a job is saved once, with its analysis", async () => {
  const first = await save("a", { result: { ...result, cvText: "secret" } });
  const second = await save("a", { title: "other" });

  assert.equal(second.id, first.id);
  assert.equal(second.title, "a");
  assert.equal((await listJobs()).length, 1);
  assert.equal(first.score, 70);
  assert.deepEqual(first.analysis.flags, []);
  assert.ok(!JSON.stringify(data).includes("secret"));
});

test("status changes are dated, and other values are ignored", async () => {
  await save("a");
  await updateJob("a", { status: "Applied", notes: "n" });
  await updateJob("a", { status: "Applied" });
  await updateJob("a", { status: "nonsense", url: "javascript:alert(1)" });

  const job = await getJob("a");
  assert.equal(job.status, "Applied");
  assert.equal(job.url, "https://dzobs.com/posao/a");
  assert.deepEqual(
    job.history.map((change) => change.status),
    ["Saved", "Applied"],
  );
  assert.ok(Date.parse(job.history[1].at));
});

test("deleting leaves nothing behind and edits don't bring a job back", async () => {
  await save("a");
  await save("b");
  await deleteJob("a");
  assert.equal(await updateJob("a", { notes: "late" }), undefined);
  assert.deepEqual(Object.keys(data), ["job:b"]);

  await deleteAllJobs();
  assert.deepEqual(data, {});
});

test("a full quota is reported and changes nothing", async () => {
  await save("a");
  const before = structuredClone(data);
  full = true;

  await assert.rejects(save("b"), /Storage is full/);
  await assert.rejects(updateJob("a", { notes: "x" }), /Storage is full/);
  assert.deepEqual(data, before);
});

test("filtering and sorting 200 jobs", async () => {
  for (let i = 0; i < 200; i++) {
    await save(`job${i}`, {
      result: i % 10 ? { ...result, score: i % 101 } : undefined,
    });
    await updateJob(`job${i}`, {
      status: STATUSES[i % STATUSES.length],
      notes: `note ${i}`,
    });
  }
  const jobs = await listJobs();
  assert.equal(selectJobs(jobs).length, 200);
  for (const status of STATUSES) {
    const found = selectJobs(jobs, { status });
    assert.ok(found.length >= 33);
    assert.ok(found.every((job) => job.status === status));
  }
  const scores = selectJobs(jobs, { sort: "score" }).map((job) => job.score);
  const scored = scores.filter((score) => score !== null);
  assert.deepEqual(scored, [...scored].sort((a, b) => b - a));
  assert.deepEqual(scores.slice(-20), Array(20).fill(null));
  const dates = selectJobs(jobs).map((job) => job.savedAt);
  assert.deepEqual(dates, [...dates].sort().reverse());
});

test("old records are migrated step by step", () => {
  const steps = {
    1: (record) => ({ ...record, b: record.a }),
    2: (record) => ({ ...record, c: record.b }),
  };
  assert.deepEqual(migrate({ schemaVersion: 1, a: 1 }, steps, 3), {
    schemaVersion: 3,
    a: 1,
    b: 1,
    c: 1,
  });
});

test("no CSV cell can start a formula", () => {
  for (const start of ["=", "+", "-", "@", " =", "\t=", "\r\n=", "\uFF1D"]) {
    assert.match(csvCell(`${start}1`), /^"'/, JSON.stringify(start));
  }
  assert.equal(csvCell('a;=1\t+2;"@x'), `"a;'=1\t'+2;'""@x"`);
  assert.equal(csvCell("line\n=1"), '"line =1"');
  assert.equal(csvCell('say "hi", ok'), '"say ""hi"", ok"');
  assert.equal(csvCell(null), '""');
  assert.equal(csvCell("x".repeat(50_000)).length, 32_002);
});

test("the CSV has a header and one line per job", async () => {
  await save("a", { title: "=HYPERLINK(1)", description: "one\ntwo" });
  const lines = toCsv(await listJobs()).split("\r\n");

  assert.equal(lines.length, 3);
  assert.ok(lines[0].startsWith('\uFEFF"Title",'));
  assert.ok(lines[1].startsWith(`"'=HYPERLINK(1)",`));
});

test("requirements are saved, and exported with missing must-haves first", async () => {
  const requirements = [
    { text: "Python", importance: "must_have", status: "met", evidence: "=Py" },
    { text: "German", importance: "must_have", status: "missing" },
  ];
  const job = await save("a", { result: { ...result, requirements } });

  assert.deepEqual(job.analysis.requirements, requirements);
  assert.ok(
    toCsv(await listJobs()).includes(
      '"Missing · Must have: German | Met · Must have: Python. From your CV: “=Py”"',
    ),
  );
});

test("a job ad without requirements is saved without a score", async () => {
  const job = await save("a", {
    result: { ...result, score: 0, requirements: [] },
  });

  assert.equal(job.score, null);
  assert.deepEqual(job.analysis.requirements, []);
});

test("a job saved before requirements existed still exports", async () => {
  await save("a");
  const [job] = await listJobs();

  assert.ok(!("requirements" in job.analysis));
  assert.ok(toCsv([job]).includes('"70"'));
});
