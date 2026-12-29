// Jobs the user chose to save. Unlike the CV and the session results, these are
// written to disk (chrome.storage.local), so nothing goes in without a click.
// The full CV text never does, but an analysis holds short quotes from it.
import { t } from "./i18n.js";
import { scoreOf } from "./requirements.js";

export const STATUSES = [
  "Saved",
  "Applied",
  "Interview",
  "Offer",
  "Rejected",
  "Withdrawn",
];
// Records keep the English status; only what is shown is translated.
export const statusLabel = (status) =>
  STATUSES.includes(status) ? t(`status${status}`) : status;
export const SCHEMA_VERSION = 1;
// One entry per job, so a write can only ever touch the job it is about.
export const JOB_PREFIX = "job:";

// `analysis.requirements` is optional, so records without it stay at version 1.
// MIGRATIONS[n] turns a version n record into version n + 1. When the record
// shape changes, raise SCHEMA_VERSION and add the step here.
const MIGRATIONS = {};

export const migrate = (
  record,
  migrations = MIGRATIONS,
  target = SCHEMA_VERSION,
) => {
  let current = record;
  // A record from a newer version of the extension is returned as it is.
  for (let version = current.schemaVersion; version < target; version++) {
    current = { ...migrations[version](current), schemaVersion: version + 1 };
  }
  return current;
};

// The message is shown to the user as is.
export class JobStoreError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "JobStoreError";
  }
}

// Each window has its own side panel, so writes are serialized across them.
const locked = (write) =>
  globalThis.navigator?.locks
    ? navigator.locks.request("jobs", write)
    : write();

// A write that fails changes nothing, so existing jobs are safe.
const store = async (record) => {
  try {
    await chrome.storage.local.set({ [JOB_PREFIX + record.key]: record });
  } catch (error) {
    throw new JobStoreError(
      /quota/i.test(error?.message)
        ? t("storageFull")
        : t("storeFailed"),
      { cause: error },
    );
  }
  return record;
};

export const getJob = async (key) => {
  const name = JOB_PREFIX + key;
  const record = (await chrome.storage.local.get(name))[name];
  return record && migrate(record);
};

export const listJobs = async () =>
  Object.entries(await chrome.storage.local.get(null))
    .filter(([name]) => name.startsWith(JOB_PREFIX))
    .map(([, record]) => migrate(record));

// Only these parts of a result are kept.
const analysisFields = (result, now) =>
  result
    ? {
        score: scoreOf(result),
        analysis: {
          ...(result.requirements && { requirements: result.requirements }),
          strengths: result.strengths,
          gaps: result.gaps,
          suggestions: result.suggestions,
          flags: result.flags ?? [],
          // the job's conditions, with quotes from the ad
          ...(result.facts && { facts: result.facts }),
        },
        analyzedAt: now,
      }
    : { score: null, analysis: null, analyzedAt: null };

// Saves a new job. A job that is already saved is returned unchanged.
export const saveJob = ({
  key,
  title,
  site,
  url,
  description,
  result,
  coverLetter,
}) =>
  locked(async () => {
    const existing = await getJob(key);
    if (existing) return existing;

    const now = new Date().toISOString();
    return store({
      schemaVersion: SCHEMA_VERSION,
      id: crypto.randomUUID(),
      key,
      site,
      url,
      title,
      company: "",
      location: "",
      description,
      ...analysisFields(result, now),
      // optional, so records without it stay at version 1
      ...(coverLetter && { coverLetter }),
      status: "Saved",
      history: [{ status: "Saved", at: now }],
      notes: "",
      savedAt: now,
      updatedAt: now,
    });
  });

const EDITABLE = ["title", "company", "location", "notes", "coverLetter"];

// `changes` may hold the editable fields, `status` and `result`. A job that has
// been deleted is not brought back.
export const updateJob = (key, changes) =>
  locked(async () => {
    const record = await getJob(key);
    if (!record) return undefined;
    if (record.schemaVersion > SCHEMA_VERSION) {
      throw new JobStoreError(t("newerVersion"));
    }

    const now = new Date().toISOString();
    const next = { ...record, updatedAt: now };
    for (const field of EDITABLE) {
      if (field in changes) next[field] = changes[field];
    }
    if (STATUSES.includes(changes.status) && changes.status !== record.status) {
      next.status = changes.status;
      next.history = [...record.history, { status: changes.status, at: now }];
    }
    if (changes.result) Object.assign(next, analysisFields(changes.result, now));
    return store(next);
  });

export const deleteJob = (key) =>
  locked(() => chrome.storage.local.remove(JOB_PREFIX + key));

export const deleteAllJobs = () =>
  locked(async () => {
    const names = Object.keys(await chrome.storage.local.get(null));
    await chrome.storage.local.remove(
      names.filter((name) => name.startsWith(JOB_PREFIX)),
    );
  });

// `status` "" means every status. `sort` is "date" (newest first) or "score"
// (highest first, jobs without a score last).
export const selectJobs = (jobs, { status = "", sort = "date" } = {}) => {
  const newest = (a, b) => b.savedAt.localeCompare(a.savedAt);
  const best = (a, b) => (b.score ?? -1) - (a.score ?? -1) || newest(a, b);
  return jobs
    .filter((job) => !status || job.status === status)
    .sort(sort === "score" ? best : newest);
};
