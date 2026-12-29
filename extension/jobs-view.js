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
import { analysisNodes } from "./render.js";

const SAVE_DELAY_MS = 400;
const CONFIRM_MS = 5000;

const filterSelect = document.getElementById("filterStatus");
const sortSelect = document.getElementById("sortJobs");
const list = document.getElementById("jobList");
const countLine = document.getElementById("jobCount");
const emptyHint = document.getElementById("emptyHint");
const listError = document.getElementById("jobsError");
const exportButton = document.getElementById("exportCsv");
const deleteAllButton = document.getElementById("deleteAll");
const view = document.getElementById("viewJobs");
const controls = document.getElementById("jobControls");
const listActions = document.getElementById("listActions");

// Items are kept between refreshes, so an open job, the cursor and text not yet
// saved survive changes to the list.
const items = new Map();
let renderVersion = 0;

const element = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const statusOption = (status) =>
  element("option", { value: status, textContent: statusLabel(status) });
filterSelect.append(...STATUSES.map(statusOption));

const date = (iso) =>
  new Date(iso).toLocaleDateString(t("localeCode"), {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

const fold = (title, content) =>
  element(
    "details",
    { className: "fold" },
    element("summary", { textContent: title }),
    content,
  );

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

const createItem = (key) => {
  const heading = element("span", { className: "saved-title" });
  const company = element("span", { className: "saved-company" });
  const status = element("span", { className: "saved-status" });
  const score = element("span", { className: "saved-score" });
  const body = element("div", { className: "saved-body" });
  const root = element(
    "details",
    { className: "saved-job" },
    element("summary", {}, heading, score, company, status),
    body,
  );
  const item = { root, record: undefined };
  let fields;
  let parts;
  // The analysis on screen, so that an open tag survives typing in the notes.
  let drawn;

  const fill = () => {
    const { record } = item;
    for (const [name, field] of Object.entries(fields)) {
      // Never overwrite what the user is typing or could not save.
      if (!field.dataset.dirty && field !== document.activeElement) {
        field.value = record[name] ?? "";
      }
    }
    // Only jobs with a draft have the field.
    fields.coverLetter.closest("label").hidden =
      record.coverLetter === undefined;
    parts.history.replaceChildren(
      ...record.history.map(({ status, at }) =>
        element("li", {
          textContent: t("historyLine", statusLabel(status), date(at)),
        }),
      ),
    );
    const { analysis, description } = record;
    const next = JSON.stringify([analysis, record.score]);
    if (next !== drawn) {
      drawn = next;
      parts.analysis.replaceChildren(
        ...(analysis
          ? analysisNodes(document, { ...analysis, score: record.score })
          : [element("p", { textContent: t("noAnalysis") })]),
      );
    }
    parts.description.textContent =
      description || t("noDescription");
  };

  // The details are built on first opening, which keeps a long list quick.
  const build = () => {
    const error = element("p", { className: "notice error", hidden: true });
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
      history: element("ul", { className: "small" }),
      analysis: element("div", { className: "analysis" }),
      description: element("div", { className: "saved-description small" }),
    };

    const link = [];
    // Only an address of a supported job page becomes a link.
    if (detectSite(item.record.url)) {
      link.push(
        element("a", {
          className: "saved-link",
          href: item.record.url,
          target: "_blank",
          rel: "noopener noreferrer",
          textContent: t("openAd"),
        }),
      );
    }

    const remove = element("button", {
      type: "button",
      className: "text bad",
      textContent: t("deleteJob"),
    });
    confirmClick(remove, async () => {
      try {
        await deleteJob(key);
      } catch (failure) {
        report(error, failure);
      }
    });

    const labelled = (...names) =>
      names.map((name) =>
        element(
          "label",
          {},
          element("span", { textContent: labels[name] }),
          name === "status"
            ? element("span", { className: "select" }, fields[name])
            : fields[name],
        ),
      );
    // Status, notes and the result. Everything else is under one row.
    const heading = (key) => element("h3", { textContent: t(key) });
    body.append(
      ...labelled("status", "notes"),
      error,
      parts.analysis,
      fold(
        t("jobDetails"),
        element(
          "div",
          { className: "details-body" },
          ...labelled("coverLetter", "title", "company", "location"),
          ...link,
          heading("jobDescription"),
          parts.description,
          heading("statusHistory"),
          parts.history,
          remove,
        ),
      ),
    );
    fill();
  };

  root.addEventListener("toggle", () => {
    if (root.open && !fields) build();
  });

  item.open = () => {
    if (!fields) build();
    root.open = true;
    root.scrollIntoView({ block: "start" });
  };

  item.update = (record) => {
    const changed = item.record?.updatedAt !== record.updatedAt;
    item.record = record;
    if (!changed) return;
    heading.textContent = record.title.trim() || t("untitledJob");
    company.textContent = [
      record.company.trim(),
      record.savedAt && date(record.savedAt),
    ]
      .filter(Boolean)
      .join(", ");
    status.textContent = statusLabel(record.status);
    const scored = record.score !== null;
    score.classList.toggle("none", !scored);
    score.replaceChildren(
      element("span", {
        className: "sr-only",
        textContent: scored ? `${t("headingScore")} ` : t("noScore"),
      }),
      element("span", {
        ariaHidden: scored ? null : "true",
        textContent: scored ? record.score : "–",
      }),
    );
    if (fields) fill();
  };
  return item;
};

export const renderJobs = async () => {
  const version = ++renderVersion;
  let jobs;
  try {
    jobs = await listJobs();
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
    : shown.length < jobs.length
      ? t("jobCount", shown.length, jobs.length)
      : "";
  // Nothing to filter, sort, export or delete.
  controls.hidden = listActions.hidden = !jobs.length;
  view.classList.toggle("empty", !jobs.length);
  emptyHint.hidden = !!jobs.length;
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
    Object.keys(changes).some((name) => name.startsWith(JOB_PREFIX))
  ) {
    renderJobs();
  }
});
