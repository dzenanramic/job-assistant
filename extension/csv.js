import { t } from "./i18n.js";
import { statusLabel } from "./jobs.js";
import {
  flagLabel,
  orderRequirements,
  requirementLine,
} from "./requirements.js";

// Spreadsheets refuse longer cells.
const MAX_CELL_CHARS = 32_000;

// A cell starting with one of these can be run as a formula. The second pattern
// covers spreadsheets set to split on ";" or tabs, which would start a new cell
// in the middle of ours.
const FORMULA_START = /^(?=[\s"]*[=+\-@＝＋－＠])/;
const FORMULA_AFTER_SEPARATOR = /([;\t])(?=[\s"]*[=+\-@＝＋－＠])/g;

export const csvCell = (value) => {
  // Line breaks are flattened for the same reason: no job text starts a line.
  const text = String(value ?? "")
    .replace(/[\r\n\u2028\u2029]+/g, " ")
    .replace(FORMULA_START, "'")
    .replace(FORMULA_AFTER_SEPARATOR, "$1'")
    .slice(0, MAX_CELL_CHARS);
  return `"${text.replaceAll('"', '""')}"`;
};

const list = (items) => (items ?? []).join(" | ");

const COLUMNS = [
  [t("fieldTitle"), (job) => job.title],
  [t("fieldCompany"), (job) => job.company],
  [t("fieldLocation"), (job) => job.location],
  [t("fieldStatus"), (job) => statusLabel(job.status)],
  [t("csvScore"), (job) => job.score],
  [t("csvSaved"), (job) => job.savedAt],
  [t("csvUrl"), (job) => job.url],
  [t("csvSite"), (job) => job.site],
  [t("fieldNotes"), (job) => job.notes],
  [
    t("statusHistory"),
    (job) => list(
        job.history.map(({ status, at }) => `${statusLabel(status)} ${at}`),
      ),
  ],
  [
    t("headingRequirements"),
    (job) =>
      list(
        orderRequirements(job.analysis?.requirements ?? []).map(
          requirementLine,
        ),
      ),
  ],
  [t("headingStrengths"), (job) => list(job.analysis?.strengths)],
  [t("headingGaps"), (job) => list(job.analysis?.gaps)],
  [t("headingSuggestions"), (job) => list(job.analysis?.suggestions)],
  [t("headingFlags"), (job) => list(job.analysis?.flags?.map(flagLabel))],
  [t("csvDescription"), (job) => job.description],
];

// The leading byte order mark makes Excel read the file as UTF-8.
export const toCsv = (jobs) =>
  "\uFEFF" +
  [
    COLUMNS.map(([name]) => csvCell(name)),
    ...jobs.map((job) => COLUMNS.map(([, value]) => csvCell(value(job)))),
  ]
    .map((cells) => cells.join(",") + "\r\n")
    .join("");
