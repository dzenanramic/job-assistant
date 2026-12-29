// Model and server text is untrusted (its input includes a third-party job ad),
// so it is only ever written as text, never parsed as HTML.

/** @typedef {import("../types/api").components["schemas"]} Schemas */

// The codes are English in every result language.
const STATUS = { met: "Met", partial: "Partly met", missing: "Missing" };
const IMPORTANCE = { must_have: "must have", nice_to_have: "nice to have" };
/** @type {Record<string, string>} */
const FLAGS = { possible_prompt_injection: "Possible prompt injection in the input" };

/** Missing must-haves first, then the server's order.
 * @param {Schemas["Requirement"][]} items
 */
export const orderRequirements = (items) => {
  /** @param {Schemas["Requirement"]} item */
  const urgent = (item) => item.status === "missing" && item.importance === "must_have";
  return [...items.filter(urgent), ...items.filter((item) => !urgent(item))];
};

/**
 * @param {string} tag
 * @param {string} text
 * @param {string} [className]
 */
const node = (tag, text, className = "") => {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
};

/** @param {string} id */
export const byId = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

/**
 * @param {string} id
 * @param {string[]} items
 */
const renderList = (id, items) => {
  const list = items.length ? items : ["None"];
  byId(id).replaceChildren(...list.map((text) => node("li", text)));
};

/** @param {Schemas["AnalyzeResult"]} result */
export const renderResult = (result) => {
  const requirements = result.requirements ?? [];
  // with no requirements the score is a placeholder, not an assessment
  const scored = requirements.length > 0;
  byId("score").textContent = scored ? `${result.score} / 100` : "Not scored";
  byId("requirementsTitle").hidden = !scored;
  byId("requirementsNote").hidden = scored;
  byId("requirementsNote").textContent = scored
    ? ""
    : "The job ad states no clear requirements, so there is no score.";
  byId("requirements").replaceChildren(
    ...orderRequirements(requirements).map((item) => {
      const li = node("li", "", item.status);
      li.append(
        node("span", `${STATUS[item.status]} · ${IMPORTANCE[item.importance]}`, "label"),
        node("span", item.text),
      );
      if (item.evidence) li.append(node("span", `From your CV: “${item.evidence}”`, "evidence"));
      return li;
    }),
  );
  renderList("strengths", result.strengths);
  renderList("gaps", result.gaps ?? []);
  renderList("suggestions", result.suggestions);
  const flags = result.flags ?? [];
  byId("flagsTitle").hidden = flags.length === 0;
  byId("flags").replaceChildren(...flags.map((flag) => node("li", FLAGS[flag] ?? flag)));
};
