// Results of earlier analyses, one per job and CV. They are derived from the CV,
// so like the CV they are kept in session storage only.
export const RESULTS_KEY = "results";
// Bumped when the results are cleared, so an analysis that was still running
// cannot put one back.
const EPOCH_KEY = "resultsEpoch";
export const MAX_RESULTS = 30;

// Each window has its own side panel, so writes are serialized across them.
const locked = (write) =>
  globalThis.navigator?.locks
    ? navigator.locks.request(RESULTS_KEY, write)
    : write();

export const hashCv = async (text) => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

const readResults = async () =>
  (await chrome.storage.session.get(RESULTS_KEY))[RESULTS_KEY] ?? [];

export const resultsEpoch = async () =>
  (await chrome.storage.session.get(EPOCH_KEY))[EPOCH_KEY] ?? 0;

// `entry` is { jobKey, cvHash, ... }. Nothing is saved if the results were
// cleared since `epoch` was read.
export const saveResult = (entry, epoch) =>
  locked(async () => {
    if ((await resultsEpoch()) !== epoch) return;

    // Newest first, so the size limit drops the oldest.
    const others = (await readResults()).filter(
      (other) =>
        other.jobKey !== entry.jobKey || other.cvHash !== entry.cvHash,
    );
    await chrome.storage.session.set({
      [RESULTS_KEY]: [entry, ...others].slice(0, MAX_RESULTS),
    });
  });

// The result for this job made with this CV, otherwise the newest one made with
// another CV, marked as outdated.
export const findResult = async (jobKey, cvHash) => {
  const forJob = (await readResults()).filter(
    (entry) => entry.jobKey === jobKey,
  );
  const current = forJob.find((entry) => entry.cvHash === cvHash);
  if (current) return { ...current, outdated: false };
  return forJob[0] && { ...forJob[0], outdated: true };
};

export const clearResults = () =>
  locked(async () => {
    await chrome.storage.session.set({
      [EPOCH_KEY]: (await resultsEpoch()) + 1,
    });
    await chrome.storage.session.remove(RESULTS_KEY);
  });
