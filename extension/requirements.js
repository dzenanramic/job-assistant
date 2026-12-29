// How the requirement by requirement match is worded and ordered. A result or
// saved job from before it existed has no `requirements` at all; an empty list
// means the job ad stated no clear requirements.
import { t } from "./i18n.js";

export const NO_REQUIREMENTS = t("reqNone");

// The backend sends these codes in English, whatever the language of the result.
const STATUS = { met: "reqMet", partial: "reqPartial", missing: "reqMissing" };
// Short, for the corner of a card.
const CARD = { met: "reqMet", partial: "reqPartly", missing: "reqMissing" };
const IMPORTANCE = { must_have: "reqMust", nice_to_have: "reqNice" };
const FLAGS = { possible_prompt_injection: "flagPromptInjection" };

const label = (keys, code) => (Object.hasOwn(keys, code) ? t(keys[code]) : code);

export const flagLabel = (flag) => label(FLAGS, flag);

const missingMustHave = (item) =>
  item.status === "missing" && item.importance === "must_have";

// Missing must-haves first, then the rest in the order of the ad's analysis.
export const orderRequirements = (items) => [
  ...items.filter(missingMustHave),
  ...items.filter((item) => !missingMustHave(item)),
];

export const statusOf = ({ status }) => label(STATUS, status);

export const cardStatusOf = ({ status }) => label(CARD, status);

const ORDER = ["missing", "partial", "met"];

// { must, nice }, each with what is missing first, then partly met, then met.
export const splitRequirements = (requirements) => {
  const sorted = [...requirements].sort(
    (a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status),
  );
  return {
    must: sorted.filter(({ importance }) => importance === "must_have"),
    nice: sorted.filter(({ importance }) => importance !== "must_have"),
  };
};

export const requirementLabel = ({ status, importance }) =>
  `${label(STATUS, status)} · ${label(IMPORTANCE, importance)}`;

export const evidenceLine = ({ evidence }) =>
  evidence ? t("evidence", evidence) : "";

export const requirementLine = (item) =>
  [`${requirementLabel(item)}: ${item.text}`, evidenceLine(item)]
    .filter(Boolean)
    .join(". ");

// The score sent with an empty list is a placeholder, not an assessment.
export const scoreOf = ({ score, requirements }) =>
  requirements?.length === 0 ? null : score;
