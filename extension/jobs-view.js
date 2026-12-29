// The "My jobs" view. Saved strings come from web pages and the model, so they
// are only ever written as text or as form values.
import { detectSite } from "./chrome-utils.js";
import { toCsv } from "./csv.js";
import { t } from "./i18n.js";
import {
  JOB_PREFIX,
  JobStoreError,
  STATUSES,
  deleteAllJobs,
  deleteJob,
  listJobs,
  selectJobs,
  statusLabel,
  updateJob,
} from "./jobs.js";
import {
  NO_REQUIREMENTS,
  flagLabel,
  orderRequirements,
  requirementLine,
} from "./requirements.js";
import {
  PREFERENCES_KEY,
  checkLine,
  checkPreferences,
  getPreferences,
  isDealBreakerConflict,
} from "./preferences.js";

const SAVE_DELAY_MS = 400;
const CONFIRM_MS = 5000;

const filterSelect = document.getElementById("filterStatus");
const sortSelect = document.getElementById("sortJobs");
const list = document.getElementById("jobList");
const countLine = document.getElementById("jobCount");
const listError = document.getElementById("jobsError");
const exportButton = document.getElementById("exportCsv");
const deleteAllButton = document.getElementById("deleteAll");

// Items are kept between refreshes, so an open job, the cursor and text not yet
// saved survive changes to the list.
const items = new Map();
let renderVersion = 0;
let preferences;

const element = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const statusOption = (status) =>
  element("option", { value: status, textContent: statusLabel(status) });
filterSelect.append(...STATUSES.map(statusOption));

const date = (iso) => new Date(iso).toLocaleDateString(t("localeCode"));

const showError = (target, message) => {
  target.textContent = message;
  target.hidden = !message;
};

const report = (target, error) => {
  console.error(error);
  showError(
    target,
    error instanceof JobStoreError ? error.message : t("genericError"),
  );
};

// The first click asks, the second one does it.
const confirmClick = (button, action) => {
  const label = button.textContent;
  let timer;
  const reset = () => {
    clearTimeout(timer);
    timer = undefined;
    button.textContent = label;
  };
  button.addEventListener("click", async () => {
    if (timer === undefined) {
      button.textContent = t("confirmDelete");
      timer = setTimeout(reset, CONFIRM_MS);
      return;
    }
    reset();
    await action();
  });
  button.addEventListener("blur", reset);
};

const analysisSection = (title, entries = []) =>
  entries.length
    ? [
        element("h4", { textContent: title }),
        element(
          "ul",
          {},
          ...entries.map((entry) => element("li", { textContent: entry })),
        ),
      ]
    : [];

// Nothing for a job saved before requirements existed.
const requirementSection = (items) => {
  if (!items) return [];
  return items.length
    ? analysisSection(
        t("headingRequirements"),
        orderRequirements(items).map(requirementLine),
      )
    : [element("p", { textContent: NO_REQUIREMENTS })];
};

// Nothing for a job analyzed without preferences. The check is made now, so it
// follows the preferences as they are, not as they were when the job was saved.
const preferenceSections = (facts) => {
  const checks = facts && preferences ? checkPreferences(preferences, facts) : [];
  return {
    breakers: analysisSection(
      t("headingDealBreakers"),
      checks.filter(isDealBreakerConflict).map(checkLine),
    ),
    others: analysisSection(
      t("headingPreferences"),
      checks.filter((check) => !isDealBreakerConflict(check)).map(checkLine),
    ),
  };
};

const createItem = (key) => {
  const heading = element("span", { className: "saved-title" });
  const meta = element("span", { className: "saved-meta" });
  const body = element("div", { className: "saved-body" });
  const root = element(
    "details",
    { className: "saved-job" },
    element("summary", {}, heading, meta),
    body,
  );
  const item = { root, record: undefined };
  let fields;
  let parts;

  const fill = () => {
    const { record } = item;
    for (const [name, field] of Object.entries(fields)) {
      // Never overwrite what the user is typing or could not save.
      if (!field.dataset.dirty && field !== document.activeElement) {
        field.value = record[name] ?? "";
      }
    }
    // Only jobs with a draft have the field.
    fields.coverLetter.parentElement.hidden = record.coverLetter === undefined;
    parts.history.replaceChildren(
      ...record.history.map(({ status, at }) =>
        element("li", {
          textContent: t("historyLine", statusLabel(status), date(at)),
        }),
      ),
    );
    const { analysis, score, description } = record;
    const { breakers, others } = preferenceSections(analysis?.facts);
    parts.analysis.replaceChildren(
      ...(analysis
        ? [
            ...breakers,
            element("h4", {
              textContent: t("scoreLine", score ?? t("scoreNone")),
            }),
            ...others,
            ...requirementSection(analysis.requirements),
            ...analysisSection(t("headingStrengths"), analysis.strengths),
            ...analysisSection(t("headingGaps"), analysis.gaps),
            ...analysisSection(t("headingSuggestions"), analysis.suggestions),
            ...analysisSection(t("headingFlags"), analysis.flags?.map(flagLabel)),
          ]
        : [element("p", { textContent: t("noAnalysis") })]),
    );
    parts.description.textContent =
      description || t("noDescription");
  };

  // The details are built on first opening, which keeps a long list quick.
  const build = () => {
    const error = element("p", { className: "saved-error", hidden: true });
    error.setAttribute("role", "alert");
    fields = {
      status: element("select", {}, ...STATUSES.map(statusOption)),
      title: element("input", { type: "text" }),
      company: element("input", { type: "text" }),
      location: element("input", { type: "text" }),
      notes: element("textarea", { rows: 4 }),
      coverLetter: element("textarea", { rows: 10 }),
    };
    const labels = {
      status: t("fieldStatus"),
      title: t("fieldTitle"),
      company: t("fieldCompany"),
      location: t("fieldLocation"),
      notes: t("fieldNotes"),
      coverLetter: t("fieldCoverLetter"),
    };

    for (const [name, field] of Object.entries(fields)) {
      let timer;
      const commit = async () => {
        clearTimeout(timer);
        if (!field.dataset.dirty) return;
        const { value } = field;
        try {
          await updateJob(key, { [name]: value });
          if (field.value === value) delete field.dataset.dirty;
          showError(error, "");
        } catch (failure) {
          report(error, failure);
        }
      };
      field.addEventListener("input", () => {
        field.dataset.dirty = "true";
        clearTimeout(timer);
        // Saved while typing too, as closing the panel fires no "change".
        timer = setTimeout(commit, SAVE_DELAY_MS);
      });
      field.addEventListener("change", commit);
    }

    parts = {
      history: element("ul"),
      analysis: element("div"),
      description: element("div", { className: "saved-description" }),
    };

    const link = [];
    // Only an address of a supported job page becomes a link.
    if (detectSite(item.record.url)) {
      link.push(
        element("a", {
          href: item.record.url,
          target: "_blank",
          rel: "noopener noreferrer",
          textContent: t("openAd"),
        }),
      );
    }

    const remove = element("button", {
      type: "button",
      className: "danger",
      textContent: t("deleteJob"),
    });
    confirmClick(remove, async () => {
      try {
        await deleteJob(key);
      } catch (failure) {
        report(error, failure);
      }
    });

    body.append(
      ...Object.entries(fields).map(([name, field]) =>
        element("label", {}, labels[name], field),
      ),
      error,
      ...link,
      element(
        "details",
        {},
        element("summary", { textContent: t("statusHistory") }),
        parts.history,
      ),
      element(
        "details",
        {},
        element("summary", { textContent: t("analysisSummary") }),
        parts.analysis,
      ),
      element(
        "details",
        {},
        element("summary", { textContent: t("jobDescription") }),
        parts.description,
      ),
      remove,
    );
    fill();
  };

  root.addEventListener("toggle", () => {
    if (root.open && !fields) build();
  });

  item.open = () => {
    if (!fields) build();
    root.open = true;
    root.scrollIntoView({ block: "nearest" });
  };

  let shownWith;
  item.update = (record) => {
    const wanted = JSON.stringify(preferences);
    const changed =
      item.record?.updatedAt !== record.updatedAt || shownWith !== wanted;
    shownWith = wanted;
    item.record = record;
    if (!changed) return;
    heading.textContent = record.title.trim() || t("untitledJob");
    meta.textContent = [
      record.company.trim(),
      statusLabel(record.status),
      record.score === null ? t("noScore") : t("metaScore", record.score),
      t("metaSaved", date(record.savedAt)),
    ]
      .filter(Boolean)
      .join(" · ");
    if (fields) fill();
  };
  return item;
};

export const renderJobs = async () => {
  const version = ++renderVersion;
  let jobs;
  try {
    jobs = await listJobs();
    preferences = await getPreferences();
  } catch (error) {
    report(listError, error);
    return;
  }
  if (version !== renderVersion) return;

  const keys = new Set(jobs.map((job) => job.key));
  for (const key of items.keys()) {
    if (!keys.has(key)) items.delete(key);
  }

  const shown = selectJobs(jobs, {
    status: filterSelect.value,
    sort: sortSelect.value,
  });
  const nodes = shown.map((record) => {
    if (!items.has(record.key)) items.set(record.key, createItem(record.key));
    const item = items.get(record.key);
    item.update(record);
    return item.root;
  });

  // Only moves what is out of place, as moving a node takes its focus away.
  const wanted = new Set(nodes);
  for (const node of [...list.children]) {
    if (!wanted.has(node)) node.remove();
  }
  nodes.forEach((node, index) => {
    if (list.children[index] !== node) {
      list.insertBefore(node, list.children[index] ?? null);
    }
  });

  countLine.textContent = !jobs.length
    ? t("noSavedJobs")
    : t("jobCount", shown.length, jobs.length);
  exportButton.disabled = !jobs.length;
  deleteAllButton.disabled = !jobs.length;
};

// Shows the list with this job open, whatever the filter was.
export const openJob = async (key) => {
  filterSelect.value = "";
  await renderJobs();
  items.get(key)?.open();
};

const exportCsv = async () => {
  showError(listError, "");
  try {
    const jobs = selectJobs(await listJobs());
    const url = URL.createObjectURL(
      new Blob([toCsv(jobs)], { type: "text/csv;charset=utf-8" }),
    );
    element("a", { href: url, download: "job-assistant-jobs.csv" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch (error) {
    report(listError, error);
  }
};

filterSelect.addEventListener("change", renderJobs);
sortSelect.addEventListener("change", renderJobs);
exportButton.addEventListener("click", exportCsv);
confirmClick(deleteAllButton, async () => {
  showError(listError, "");
  try {
    await deleteAllJobs();
  } catch (error) {
    report(listError, error);
  }
});
chrome.storage.local.onChanged.addListener((changes) => {
  if (
    changes[PREFERENCES_KEY] ||
    Object.keys(changes).some((name) => name.startsWith(JOB_PREFIX))
  ) {
    renderJobs();
  }
});
