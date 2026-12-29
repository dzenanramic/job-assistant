import { t } from "./i18n.js";
import {
  checkLabel,
  checkPreferences,
  checkQuotes,
  checkText,
  hasPreferences,
  isDealBreakerConflict,
} from "./preferences.js";
import {
  NO_REQUIREMENTS,
  evidenceLine,
  flagLabel,
  orderRequirements,
  requirementLabel,
  scoreOf,
} from "./requirements.js";

// Model output is untrusted (its input includes the scraped job page), so it is
// only ever written as text, never parsed as HTML.
const renderList = (list, items) => {
  list.replaceChildren(
    ...items.map((item) => {
      const li = list.ownerDocument.createElement("li");
      li.textContent = item;
      return li;
    }),
  );
};

const renderRequirements = (list, items) => {
  const line = (tag, className, text) => {
    const node = list.ownerDocument.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  };
  list.replaceChildren(
    ...orderRequirements(items).map((item) => {
      const li = line("li", item.status, "");
      li.replaceChildren(
        line("span", "requirement-label", requirementLabel(item)),
        line("span", "requirement-text", item.text),
        ...(item.evidence
          ? [line("span", "requirement-evidence", evidenceLine(item))]
          : []),
      );
      return li;
    }),
  );
};

export const renderResult = (elements, result) => {
  const { requirements } = result;
  elements.score.innerText = scoreOf(result) ?? t("noScore");
  // Results from before requirements existed have no such section.
  elements.requirementsTitle.hidden = !requirements;
  elements.requirementsNote.hidden = requirements?.length !== 0;
  elements.requirementsNote.textContent =
    requirements?.length === 0 ? NO_REQUIREMENTS : "";
  renderRequirements(elements.requirements, requirements ?? []);
  renderList(elements.strengths, result.strengths);
  renderList(elements.gaps, result.gaps);
  renderList(elements.suggestions, result.suggestions);
  renderList(elements.flags, (result.flags ?? []).map(flagLabel));
};

// Quotes come from the job page, so they too are only written as text.
const renderChecks = (list, checks) => {
  const line = (className, text) => {
    const node = list.ownerDocument.createElement("span");
    node.className = className;
    node.textContent = text;
    return node;
  };
  list.replaceChildren(
    ...checks.map((check) => {
      const li = list.ownerDocument.createElement("li");
      li.className = check.status;
      li.replaceChildren(
        line("requirement-label", checkLabel(check)),
        line("requirement-text", checkText(check)),
        ...checkQuotes(check).map((quote) =>
          line("requirement-evidence", quote),
        ),
      );
      return li;
    }),
  );
};

// Conflicting deal-breakers go above the score, the other preferences below it.
export const renderPreferences = (elements, preferences, { facts }) => {
  const wanted = hasPreferences(preferences);
  const checks = wanted && facts ? checkPreferences(preferences, facts) : [];
  const breakers = checks.filter(isDealBreakerConflict);
  const others = checks.filter((check) => !isDealBreakerConflict(check));

  elements.dealBreakersTitle.hidden = !breakers.length;
  renderChecks(elements.dealBreakers, breakers);
  // Without facts nothing is known, which is not the same as "not stated".
  const unread = wanted && !facts;
  elements.preferencesTitle.hidden = !unread && !others.length;
  elements.preferencesNote.hidden = !unread;
  elements.preferencesNote.textContent = unread ? t("prefUnread") : "";
  renderChecks(elements.preferences, others);
};
