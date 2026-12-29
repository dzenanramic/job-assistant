// First, so that the page has its text before any other module reads it.
import "./localize.js";
import { t } from "./i18n.js";
import { LANGUAGE_KEY, getLanguage, saveLanguage } from "./language.js";
import {
  activeTab,
  extractText,
  jobFromTab,
  UNSUPPORTED_PAGE,
} from "./chrome-utils.js";
import { draftLetter, sendTextToApi, tailorCv } from "./api.js";
import { createLetter } from "./letter.js";
import { createTailor } from "./tailor.js";
import { ExtractError, prepareJobText } from "./text-utils.js";
import { extractPdfText } from "./file-utils.js";
import { renderPreferences, renderResult } from "./render.js";
import {
  PREFERENCES_KEY,
  getPreferences,
  hasPreferences,
} from "./preferences.js";
import { scoreOf } from "./requirements.js";
import { readCv } from "./cv.js";
import {
  RESULTS_KEY,
  clearResults,
  findResult,
  hashCv,
  resultsEpoch,
  saveResult,
} from "./results.js";
import {
  JOB_PREFIX,
  JobStoreError,
  getJob,
  saveJob,
  statusLabel,
  updateJob,
} from "./jobs.js";
import { openJob, renderJobs } from "./jobs-view.js";

const extractButton = document.querySelector("#extract");
const extractLabel = document.getElementById("extractLabel");
const statusDiv = document.getElementById("status");
const cvInput = document.getElementById("cvInput");
const languageSelect = document.getElementById("language");
const resultDiv = document.getElementById("result");
const errorDiv = document.getElementById("error");
const jobDiv = document.getElementById("job");
const jobTitleDiv = document.getElementById("jobTitle");
const jobSiteDiv = document.getElementById("jobSite");
const resultJob = document.getElementById("resultJob");
const outdatedNote = document.getElementById("outdated");
const warningDiv = document.getElementById("warning");
let score = document.getElementById("score");
const requirementsTitle = document.getElementById("requirementsTitle");
const requirementsNote = document.getElementById("requirementsNote");
const requirements = document.getElementById("requirements");
let strengths = document.getElementById("strengths");
let gaps = document.getElementById("gaps");
let suggestions = document.getElementById("suggestions");
let flags = document.getElementById("flags");
const preferenceElements = Object.fromEntries(
  [
    "dealBreakersTitle",
    "dealBreakers",
    "preferencesTitle",
    "preferencesNote",
    "preferences",
  ].map((id) => [id, document.getElementById(id)]),
);

const saveButton = document.getElementById("saveJob");
const savedNote = document.getElementById("savedNote");
const openSavedButton = document.getElementById("openSaved");
const updateSavedButton = document.getElementById("updateSaved");
const saveMessage = document.getElementById("saveMessage");
const tabButtons = {
  current: document.getElementById("showCurrent"),
  jobs: document.getElementById("showJobs"),
};
const views = {
  current: document.getElementById("viewCurrent"),
  jobs: document.getElementById("viewJobs"),
};

const uploadTitle = document.getElementById("uploadTitle");
const uploadHint = document.getElementById("uploadHint");
const cvDetails = document.getElementById("cvDetails");
const cvCount = document.getElementById("cvCount");
const cvPreview = document.getElementById("cvPreview");
const removeCvButton = document.getElementById("removeCv");
const emptyTitle = uploadTitle.textContent;
const emptyHint = uploadHint.textContent;

const tailor = createTailor({
  elements: {
    section: document.getElementById("tailor"),
    button: document.getElementById("tailorButton"),
    status: document.getElementById("tailorStatus"),
    error: document.getElementById("tailorError"),
    list: document.getElementById("tailorResults"),
  },
  copy: (text) => navigator.clipboard.writeText(text),
});

const letter = createLetter({
  elements: {
    section: document.getElementById("letter"),
    tone: document.getElementById("letterTone"),
    length: document.getElementById("letterLength"),
    button: document.getElementById("letterButton"),
    status: document.getElementById("letterStatus"),
    error: document.getElementById("letterError"),
    draft: document.getElementById("letterDraft"),
    text: document.getElementById("letterText"),
    removed: document.getElementById("letterRemoved"),
    removedList: document.getElementById("letterRemovedList"),
    flagged: document.getElementById("letterFlaggedNote"),
    copyButton: document.getElementById("letterCopy"),
    warning: document.getElementById("letterWarning"),
  },
  copy: (text) => navigator.clipboard.writeText(text),
  // Does nothing unless the job is saved.
  persist: (jobKey, coverLetter) => updateJob(jobKey, { coverLetter }),
});

// A CV is personal data, so it goes in session storage, not local storage: it
// survives closing the side panel but not the browser, and is not written to disk.
// By default content scripts cannot read session storage. Keep it that way.
const CV_KEY = "cv";
const PREVIEW_CHARS = 200;

let cvText = "";
// Bumped on every selection, so a slower, older parse or restore is ignored.
let cvVersion = 0;

let cvHash = Promise.resolve("");
// A problem with the CV or the request itself, not tied to one job.
let notice = "";
// Per job key: analyses in progress, their errors, and results that could not be
// stored.
const pending = new Map();
const jobErrors = new Map();
const unsaved = new Map();
// What the last click on Save job had to say, per job key.
const saveNotes = new Map();
const saving = new Set();
let renderVersion = 0;

// Unchanged text is left alone, so screen readers don't announce it again.
const show = (element, text, target = element) => {
  if (target.textContent !== text) target.textContent = text;
  element.hidden = !text;
};

// The result of the job in the tab, from this session.
const currentEntry = async (jobKey) => {
  const hash = await cvHash;
  const memory = unsaved.get(jobKey);
  return memory
    ? { ...memory, outdated: memory.cvHash !== hash }
    : findResult(jobKey, hash);
};

const sameAnalysis = (saved, result) =>
  saved.score === scoreOf(result) &&
  ["requirements", "strengths", "gaps", "suggestions", "flags", "facts"].every(
    (key) =>
      JSON.stringify(saved.analysis?.[key] ?? []) ===
      JSON.stringify(result[key] ?? []),
  );

// What "Tailor my CV" and the cover letter would work on: a current analysis with
// requirements.
const draftContext = (job, entry) => {
  const requirements = entry?.result.requirements;
  if (!requirements?.length || entry.outdated || !cvText) return null;
  const cv = cvText;
  // The job text is not kept, so the page is read again.
  const jobText = async () => {
    const tab = await activeTab();
    if (jobFromTab(tab)?.key !== job.key) {
      throw new ExtractError(t("pageChanged"));
    }
    const { text } = prepareJobText(await extractText(tab));
    // Removed or replaced meanwhile: the old CV must not be sent.
    if (cv !== cvText) throw new Error(t("tailorCvChanged"));
    return text;
  };
  return { cv, requirements, jobText };
};

const tailorContext = (job, entry) => {
  const context = draftContext(job, entry);
  if (!context) return null;
  const { cv, requirements, jobText } = context;
  return {
    key: JSON.stringify([job.key, entry.cvHash, requirements]),
    run: async () => {
      const language = languageSelect.value;
      return tailorCv(await jobText(), cv, requirements, { language });
    },
  };
};

// One draft per job and CV, so that a new analysis does not hide an edited one.
const letterKey = (jobKey, cvHash) => JSON.stringify([jobKey, cvHash]);

const letterContext = (job, entry, saved) => {
  const context = draftContext(job, entry);
  if (!context) return null;
  const { cv, requirements, jobText } = context;
  return {
    key: letterKey(job.key, entry.cvHash),
    jobKey: job.key,
    saved: saved?.coverLetter,
    run: async (options) => {
      const language = languageSelect.value;
      return draftLetter(await jobText(), cv, requirements, {
        ...options,
        language,
      });
    },
  };
};

// The one place that decides what is shown about a job. Everything is looked up
// by the job in the active tab, so another job's result can't stay on screen.
const render = async () => {
  const version = ++renderVersion;
  let job;
  let entry;
  let saved;
  let preferences;
  try {
    job = jobFromTab(await activeTab());
    if (job && !pending.has(job.key)) entry = await currentEntry(job.key);
    if (job) saved = await getJob(job.key);
    preferences = await getPreferences();
  } catch (error) {
    console.error(error);
  }
  // A newer call has more recent information.
  if (version !== renderVersion) return;

  const running = job && pending.get(job.key);
  // The title read during analysis is more reliable than the tab's.
  const title = entry?.title ?? running?.title ?? job?.title;
  jobDiv.hidden = false;
  show(jobTitleDiv, title ?? t("noJobPage"));
  show(jobSiteDiv, job?.site.name ?? "");

  extractButton.disabled = !!running;
  extractButton.setAttribute("aria-busy", String(!!running));
  extractLabel.textContent = running ? t("analyzing") : t("analyze");
  statusDiv.textContent = running
    ? running.message
    : job && !entry
      ? t("readyToAnalyze")
      : "";

  saveButton.hidden = !job || !!saved;
  saveButton.disabled = !!job && saving.has(job.key);
  show(savedNote, saved ? t("savedStatus", statusLabel(saved.status)) : "");
  openSavedButton.hidden = !saved;
  openSavedButton.dataset.key = saved?.key ?? "";
  updateSavedButton.hidden = !(
    saved &&
    entry &&
    !entry.outdated &&
    !sameAnalysis(saved, entry.result)
  );
  show(saveMessage, (job && saveNotes.get(job.key)) || "");

  show(warningDiv, (running ?? entry)?.warnings.join(" ") ?? "");
  show(errorDiv, notice || (job && jobErrors.get(job.key)) || "");

  tailor.show(running ? null : tailorContext(job, entry));
  letter.show(running ? null : letterContext(job, entry, saved));

  if (running) {
    resultDiv.className = "loading";
  } else if (entry) {
    renderResult(
      {
        score,
        requirementsTitle,
        requirementsNote,
        requirements,
        strengths,
        gaps,
        suggestions,
        flags,
      },
      entry.result,
    );
    if (preferences) {
      renderPreferences(preferenceElements, preferences, entry.result);
    }
    show(resultJob, `${entry.title} (${job.site.name})`);
    show(
      outdatedNote,
      entry.outdated ? t("outdated") : "",
    );
    resultDiv.className = "show";
  } else {
    resultDiv.className = "";
  }
};

const showError = (message) => {
  notice = message;
  show(errorDiv, message);
};

const setCv = (text, fileName) => {
  cvText = text;
  cvHash = text ? hashCv(text) : Promise.resolve("");
  uploadTitle.textContent = text ? t("cvAdded") : emptyTitle;
  uploadHint.textContent = text ? t("cvReplaceHint", fileName) : emptyHint;

  const flat = text.replace(/\s+/g, " ");
  cvDetails.hidden = !text;
  cvCount.textContent = text
    ? t("cvCount", text.length.toLocaleString(t("localeCode")))
    : "";
  cvPreview.textContent =
    flat.length > PREVIEW_CHARS ? `${flat.slice(0, PREVIEW_CHARS)}...` : flat;
};

// Returns whether it worked. If saving fails, the CV still works until the panel
// closes.
const storeCv = async (cv) => {
  try {
    if (cv) await chrome.storage.session.set({ [CV_KEY]: cv });
    else await chrome.storage.session.remove(CV_KEY);
    return true;
  } catch (error) {
    console.error(error);
    return false;
  }
};

const restoreCv = async () => {
  const version = cvVersion;
  try {
    const { [CV_KEY]: cv } = await chrome.storage.session.get(CV_KEY);
    if (cv && version === cvVersion) setCv(cv.text, cv.fileName);
  } catch (error) {
    console.error(error);
  }
};

const restoreLanguage = async () => {
  try {
    languageSelect.value = await getLanguage(navigator.language);
  } catch (error) {
    console.error(error);
  }
};

const handleLanguage = async () => {
  try {
    await saveLanguage(languageSelect.value);
  } catch (error) {
    // It still applies until the panel closes.
    console.error(error);
  }
};

const handleExtract = async () => {
  await Promise.all([cvRestored, languageRestored]);
  showError("");
  if (!cvText) {
    showError(t("addCvFirst"));
    return;
  }

  // The CV and the job are fixed here; either can change while this runs.
  const cv = cvText;
  const hash = cvHash;
  const language = languageSelect.value;
  const tab = await activeTab();
  const job = jobFromTab(tab);
  if (!job) {
    showError(UNSUPPORTED_PAGE);
    return;
  }
  if (pending.has(job.key)) return;

  const running = {
    title: job.title,
    message: t("extracting"),
    warnings: [],
  };
  pending.set(job.key, running);
  jobErrors.delete(job.key);
  render();

  try {
    const epoch = await resultsEpoch();
    const page = await extractText(tab);
    running.title = page.jobTitle || job.title;

    const { text, warnings } = prepareJobText(page);
    running.warnings = warnings;
    running.message = t("analyzingJob");
    render();

    const entry = {
      jobKey: job.key,
      cvHash: await hash,
      title: running.title,
      warnings,
      // The preferences themselves are not sent.
      result: await sendTextToApi(text, cv, {
        language,
        jobFacts: hasPreferences(await getPreferences()),
      }),
    };
    try {
      await saveResult(entry, epoch);
      unsaved.delete(job.key);
    } catch (error) {
      console.error(error);
      unsaved.set(job.key, entry);
    }
  } catch (error) {
    console.error(error);
    jobErrors.set(
      job.key,
      error instanceof ExtractError
        ? error.message
        : t("errorPrefix", error.message),
    );
  } finally {
    pending.delete(job.key);
    render();
  }
};

// Runs a click that writes a saved job, and keeps what it says with that job.
const writeSavedJob = async (write) => {
  const tab = await activeTab();
  const job = jobFromTab(tab);
  if (!job || saving.has(job.key)) return;

  saving.add(job.key);
  saveNotes.delete(job.key);
  render();
  try {
    const note = await write(job, tab);
    if (note) saveNotes.set(job.key, note);
  } catch (error) {
    console.error(error);
    saveNotes.set(
      job.key,
      error instanceof JobStoreError || error instanceof ExtractError
        ? error.message
        : t("saveFailed"),
    );
  } finally {
    saving.delete(job.key);
    render();
  }
};

// Saving reads the page again for its copy of the ad. Nothing is sent anywhere.
const handleSave = () =>
  writeSavedJob(async (job, tab) => {
    const entry = await currentEntry(job.key);
    let title = entry?.title ?? job.title;
    let description = "";
    try {
      const page = await extractText(tab);
      title = entry?.title ?? (page.jobTitle || job.title);
      description = prepareJobText(page).text;
    } catch (error) {
      // The job is still worth tracking if its text can't be read, but not if
      // the tab has moved to another ad.
      if (jobFromTab(await activeTab())?.key !== job.key) throw error;
      console.error(error);
    }
    await saveJob({
      key: job.key,
      title,
      site: job.site.id,
      url: job.url,
      description,
      result: entry?.result,
      coverLetter:
        entry && letter.draftFor(letterKey(job.key, entry.cvHash)),
    });
    return description
      ? ""
      : t("savedWithoutDescription");
  });

const handleUpdateSaved = () =>
  writeSavedJob(async (job) => {
    const entry = await currentEntry(job.key);
    if (entry) await updateJob(job.key, { result: entry.result });
  });

const showView = (name) => {
  for (const [key, view] of Object.entries(views)) {
    view.hidden = key !== name;
    tabButtons[key].setAttribute("aria-pressed", String(key === name));
  }
};

const handleAddCv = async () => {
  const file = cvInput.files[0];
  if (!file) return;
  // Otherwise selecting the same file again does not fire "change".
  cvInput.value = "";

  const version = ++cvVersion;
  showError("");
  // Drop the previous CV first, so a failed replacement can't leave it in use.
  setCv("");
  uploadTitle.textContent = t("readingCv");
  await storeCv(null);

  try {
    const text = await readCv(file, extractPdfText);
    if (version !== cvVersion) return;
    setCv(text, file.name);
    render();
    await storeCv({ text, fileName: file.name });
  } catch (error) {
    if (version !== cvVersion) return;
    console.error(error);
    setCv("");
    showError(error.message);
    render();
  }
};

const handleRemoveCv = async () => {
  // Also discards a parse or restore that is still running.
  cvVersion++;
  showError("");
  setCv("");
  // The results are about this CV, so they go with it.
  unsaved.clear();
  tailor.clear();
  letter.clear();
  let cleared = true;
  try {
    await clearResults();
  } catch (error) {
    console.error(error);
    cleared = false;
  }
  if (!(await storeCv(null)) || !cleared) {
    showError(t("removeFailed"));
  }
  render();
};

// Each window has its own side panel, so a CV removed in one must not stay in use
// in another.
chrome.storage.session.onChanged.addListener((changes) => {
  const removed = changes[CV_KEY] && !changes[CV_KEY].newValue && cvText;
  if (removed) {
    setCv("");
    tailor.clear();
    letter.clear();
  }
  if (removed || changes[RESULTS_KEY]) render();
});

chrome.storage.local.onChanged.addListener((changes) => {
  // Chosen in another window.
  if (changes[LANGUAGE_KEY]) restoreLanguage();
  if (
    changes[PREFERENCES_KEY] ||
    Object.keys(changes).some((name) => name.startsWith(JOB_PREFIX))
  ) {
    render();
  }
});

// These only update what is shown. Analysis starts from the button alone.
chrome.tabs.onActivated.addListener(() => {
  notice = "";
  render();
});
// Covers page loads and in-page navigation. `url` and `title` are only reported
// for supported sites; leaving one still shows up as a `status` change.
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!tab.active || !(change.url || change.title || change.status)) return;
  if (change.url) notice = "";
  render();
});

extractButton.addEventListener("click", handleExtract);
removeCvButton.addEventListener("click", handleRemoveCv);
cvInput.addEventListener("change", handleAddCv);
languageSelect.addEventListener("change", handleLanguage);
saveButton.addEventListener("click", handleSave);
updateSavedButton.addEventListener("click", handleUpdateSaved);
openSavedButton.addEventListener("click", () => {
  showView("jobs");
  openJob(openSavedButton.dataset.key);
});
tabButtons.current.addEventListener("click", () => showView("current"));
tabButtons.jobs.addEventListener("click", () => {
  showView("jobs");
  renderJobs();
});
const languageRestored = restoreLanguage();
const cvRestored = restoreCv();
cvRestored.then(render);
