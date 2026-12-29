import { t } from "./i18n.js";
import {
  NO_REQUIREMENTS,
  flagLabel,
  cardStatusOf,
  scoreOf,
  splitRequirements,
} from "./requirements.js";

// Model output is untrusted (its input includes the scraped job page), so it is
// only ever written as text, never parsed as HTML.
export const node = (doc, tag, className = "", text = "") => {
  const element = doc.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
};

const parent = (doc, tag, className, ...children) => {
  const element = node(doc, tag, className);
  element.append(...children);
  return element;
};

// Only text the server has found in the CV is marked as yours.
const evidenceNode = (doc, { status, evidence }) =>
  evidence
    ? parent(
        doc,
        "p",
        "requirement-evidence",
        node(doc, "mark", "", evidence),
      )
    : node(
        doc,
        "p",
        "requirement-evidence",
        t(status === "missing" ? "missingInCv" : "noQuote"),
      );

// What the CV meets takes one row, which opens to the line of the CV. With no
// quote there is nothing to open.
const metRow = (doc, item) => {
  const head = [
    node(doc, "span", "requirement-text", item.text),
    node(doc, "span", "requirement-status sr-only", cardStatusOf(item)),
  ];
  return parent(
    doc,
    "li",
    "card requirement met met-row",
    item.evidence
      ? parent(
          doc,
          "details",
          "",
          parent(doc, "summary", "", ...head),
          parent(
            doc,
            "div",
            "have",
            node(doc, "p", "have-head", t("youHave")),
            evidenceNode(doc, item),
          ),
        )
      : parent(doc, "p", "plain", ...head),
  );
};

// What is missing or partly met: what the ad asks, and what the CV has, tinted by
// the status.
const gapCard = (doc, item) =>
  parent(
    doc,
    "li",
    `card requirement ${item.status}`,
    parent(
      doc,
      "p",
      "card-head",
      node(doc, "span", "", t("theyAsk")),
      node(doc, "span", "requirement-status", cardStatusOf(item)),
    ),
    node(doc, "p", "requirement-text", item.text),
    node(doc, "p", "have-head", t("youHave")),
    evidenceNode(doc, item),
  );

const requirementCard = (doc, item) =>
  item.status === "met" ? metRow(doc, item) : gapCard(doc, item);

const section = (doc, title, ...children) =>
  parent(doc, "section", "", node(doc, "h3", "", title), ...children);

const cards = (doc, items) =>
  parent(doc, "ul", "cards", ...items.map((item) => requirementCard(doc, item)));

// Every must-have as a card. Nice-to-haves are closed behind one row, unless the ad
// states nothing else.
const requirementNodes = (doc, requirements) => {
  const { must, nice } = splitRequirements(requirements);
  if (!must.length) return [section(doc, t("reqNice"), cards(doc, nice))];
  return [
    section(doc, t("mustHaves"), cards(doc, must)),
    ...(nice.length
      ? [
          parent(
            doc,
            "details",
            "fold nice",
            node(doc, "summary", "", t("niceCount", nice.length)),
            cards(doc, nice),
          ),
        ]
      : []),
  ];
};

const paragraphs = (doc, items) => items.map((item) => node(doc, "p", "", item));

// The suggestions, closed behind one row. Empty when there are none.
export const tipsNodes = (doc, suggestions) => {
  if (!suggestions?.length) return [];
  const count = suggestions.length;
  return [
    parent(
      doc,
      "details",
      "fold tips",
      node(
        doc,
        "summary",
        "",
        count === 1 ? t("tipsOne") : t("tipsMany", count),
      ),
      ...paragraphs(doc, suggestions),
    ),
  ];
};

const text = (doc, title, items) =>
  items?.length ? [section(doc, title, ...paragraphs(doc, items))] : [];

export const flagNodes = (doc, flags) =>
  (flags ?? []).map((flag) => node(doc, "p", "notice", flagLabel(flag)));

// The score, how many requirements it stands for, and the bar. Nothing without a
// score.
export const scoreNodes = (doc, result) => {
  const score = scoreOf(result) ?? null;
  if (score === null) return [];
  const requirements = result.requirements ?? [];
  const bar = parent(doc, "div", "bar", node(doc, "span"));
  bar.firstChild.style.width = `${Math.min(Math.max(Number(score) || 0, 0), 100)}%`;
  // the number above says the same
  bar.setAttribute("aria-hidden", "true");

  const must = requirements.filter((item) => item.importance === "must_have");
  const counted = must.length ? must : requirements;
  const met = counted.filter(({ status }) => status === "met").length;
  return [
    parent(
      doc,
      "div",
      "score-line",
      parent(
        doc,
        "p",
        "score",
        node(doc, "span", "sr-only", `${t("headingScore")} `),
        node(doc, "strong", "", String(score)),
        node(doc, "span", "sr-only", ` ${t("scoreScale")}`),
      ),
      ...(counted.length
        ? [
            node(
              doc,
              "p",
              "counts",
              t(must.length ? "countMust" : "countNice", met, counted.length),
            ),
          ]
        : []),
    ),
    bar,
  ];
};

// Everything shown about one analysis, in the panel and in a saved job. Results from
// before requirements existed have no `requirements`; an empty list means the ad
// stated none. The panel places the flags, the score and the tips itself.
export const analysisNodes = (
  doc,
  result,
  { tips = true, score = true, flags = true } = {},
) => {
  const requirements = result.requirements ?? [];
  return [
    // First, as it is about how far to trust the rest.
    ...(flags ? flagNodes(doc, result.flags) : []),
    ...((scoreOf(result) ?? null) === null
      ? [node(doc, "h3", "", t("noScore"))]
      : score
        ? scoreNodes(doc, result)
        : []),
    ...(result.requirements?.length === 0
      ? [node(doc, "p", "small", NO_REQUIREMENTS)]
      : []),
    ...(requirements.length ? requirementNodes(doc, requirements) : []),
    // With requirements these only repeat them. Without, there is nothing else.
    ...(requirements.length
      ? []
      : [
          ...text(doc, t("headingStrengths"), result.strengths),
          ...text(doc, t("headingGaps"), result.gaps),
        ]),
    ...(tips ? tipsNodes(doc, result.suggestions) : []),
  ];
};
