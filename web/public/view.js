// Model and server text is untrusted (its input includes a third-party job ad),
// so it is only ever written as text, never parsed as HTML.

/** @typedef {import("../types/api").components["schemas"]} Schemas */
/** @typedef {Schemas["Requirement"]} Requirement */

// The codes are English in every result language.
/** @type {Record<Requirement["status"], string>} */
const STATUS = { met: "Met", partial: "Partly", missing: "Missing" };
/** @type {Record<string, string>} */
const FLAGS = { possible_prompt_injection: "Possible prompt injection" };

/** @type {Requirement["status"][]} */
const MISSING_FIRST = ["missing", "partial", "met"];
/** Each with what is missing first, then partly met, then met.
 * @param {Requirement[]} requirements
 */
export const splitRequirements = (requirements) => {
  const sorted = [...requirements].sort(
    (a, b) => MISSING_FIRST.indexOf(a.status) - MISSING_FIRST.indexOf(b.status),
  );
  return {
    must: sorted.filter(({ importance }) => importance === "must_have"),
    nice: sorted.filter(({ importance }) => importance !== "must_have"),
  };
};

/**
 * @param {string} tag
 * @param {string} className
 * @param {...(string | Node)} children
 */
const node = (tag, className, ...children) => {
  const element = document.createElement(tag);
  element.className = className;
  element.append(...children);
  return element;
};

/** @param {string} id */
export const byId = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

/** Only text the server has found in the CV is marked as yours.
 * @param {Requirement} item
 */
const evidence = (item) =>
  node(
    "p",
    "requirement-evidence",
    item.evidence
      ? node("mark", "", item.evidence)
      : item.status === "missing"
        ? "Nothing yet"
        : "No matching line",
  );

/** @param {Requirement} item */
const requirementCard = (item) =>
  node(
    "li",
    `card requirement ${item.status}`,
    node(
      "p",
      "card-head",
      node("span", "", "They ask"),
      node("span", "requirement-status", STATUS[item.status]),
    ),
    node("p", "requirement-text", item.text),
    node("p", "have-head", "You have"),
    evidence(item),
  );

/**
 * @param {string} title
 * @param {...Node} children
 */
const section = (title, ...children) => node("section", "", node("h2", "", title), ...children);

/** @param {Requirement[]} items */
const cards = (items) => node("ul", "cards", ...items.map(requirementCard));

/** Every must-have as a card. Nice-to-haves are closed behind one row, unless the ad
 * states nothing else.
 * @param {Requirement[]} requirements
 */
const requirementNodes = (requirements) => {
  const { must, nice } = splitRequirements(requirements);
  if (!must.length) return [section("Nice to have", cards(nice))];
  return [
    section("Must-haves", cards(must)),
    ...(nice.length
      ? [node("details", "fold nice", node("summary", "", `Nice to have (${nice.length})`), cards(nice))]
      : []),
  ];
};

/** @param {string[]} items */
const paragraphs = (items) => items.map((item) => node("p", "", item));

/**
 * @param {string} title
 * @param {string[] | undefined} items
 */
const text = (title, items) => (items?.length ? [section(title, ...paragraphs(items))] : []);

/** @param {string[] | undefined} suggestions */
const tips = (suggestions) =>
  suggestions?.length
    ? [
        node(
          "details",
          "fold tips",
          node("summary", "", suggestions.length === 1 ? "1 tip" : `${suggestions.length} tips`),
          ...paragraphs(suggestions),
        ),
      ]
    : [];

/**
 * @param {number} score
 * @param {Requirement[]} requirements
 */
const summary = (score, requirements) => {
  const fill = node("span", "");
  fill.style.width = `${Math.min(Math.max(score, 0), 100)}%`;
  const bar = node("div", "bar", fill);
  // the number above says the same
  bar.setAttribute("aria-hidden", "true");

  const must = requirements.filter((item) => item.importance === "must_have");
  const counted = must.length ? must : requirements;
  const met = counted.filter(({ status }) => status === "met").length;
  return [
    node(
      "p",
      "score",
      node("span", "sr-only", "Score "),
      node("strong", "", String(score)),
      node("span", "sr-only", " of 100"),
    ),
    bar,
    node("p", "counts", `${met} of ${counted.length} ${must.length ? "must-haves" : "nice-to-haves"}`),
  ];
};

/** @param {Schemas["AnalyzeResult"]} result */
export const renderResult = (result) => {
  const requirements = result.requirements ?? [];

  byId("result").replaceChildren(
    // first, as it is about how far to trust the rest
    ...(result.flags ?? []).map((flag) => node("p", "notice", FLAGS[flag] ?? flag)),
    // with no requirements the score is a placeholder, not an assessment
    ...(requirements.length
      ? [
          ...summary(result.score, requirements),
          ...requirementNodes(requirements),
        ]
      : [
          node("h2", "", "No score"),
          node("p", "hint", "No requirements found. Is the whole ad there?"),
          // with requirements these only repeat them
          ...text("What fits", result.strengths),
          ...text("What is missing", result.gaps),
        ]),
    ...tips(result.suggestions),
  );
};
