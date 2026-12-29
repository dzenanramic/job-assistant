// What the user wants from a job, and the check of a job's conditions against it.
// The preferences stay in this browser: the server only reads the conditions from
// the ad, and the comparison is made here, so it can't affect the score.
import { t } from "./i18n.js";

export const PREFERENCES_KEY = "preferences";

export const CHOICES = {
  workModel: ["remote", "hybrid", "on_site"],
  seniority: ["intern", "junior", "mid", "senior", "lead"],
  contract: ["permanent", "fixed_term", "freelance", "internship"],
  languages: (
    "en bs hr sr sl mk sq de fr it es pt nl sv no da fi pl cs sk hu ro bg el " +
    "tr ru uk ar zh ja"
  ).split(" "),
};
export const CURRENCIES = "EUR USD GBP CHF BAM RSD MKD SEK NOK DKK PLN".split(" ");
export const PERIODS = ["hour", "month", "year"];
export const BASES = ["gross", "net"];
export const CATEGORIES = [
  "workModel",
  "locations",
  "salary",
  "seniority",
  "contract",
  "languages",
];
const MAX_LOCATIONS = 10;

const oneOf = (value, allowed, fallback) =>
  allowed.includes(value) ? value : fallback;

export const parseLocations = (text) =>
  text
    .split(/[,;\n]/)
    .map((part) => part.trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, MAX_LOCATIONS);

// Whatever is stored, the result has every field.
export const normalizePreferences = (stored) => {
  const list = (name) => {
    const values = stored?.[name]?.values;
    return Array.isArray(values) ? values : [];
  };
  const preference = (name, fields) => ({
    ...fields,
    dealBreaker: stored?.[name]?.dealBreaker === true,
  });
  const chosen = (name) =>
    preference(name, {
      values: CHOICES[name].filter((value) => list(name).includes(value)),
    });
  const salary = stored?.salary;
  return {
    workModel: chosen("workModel"),
    locations: preference("locations", {
      values: list("locations").filter((value) => typeof value === "string"),
    }),
    salary: preference("salary", {
      min: Number.isFinite(salary?.min) && salary.min > 0 ? salary.min : null,
      currency: oneOf(salary?.currency, CURRENCIES, "EUR"),
      period: oneOf(salary?.period, PERIODS, "month"),
      basis: oneOf(salary?.basis, BASES, ""),
    }),
    seniority: chosen("seniority"),
    contract: chosen("contract"),
    languages: chosen("languages"),
  };
};

export const hasPreferences = (preferences) =>
  preferences.salary.min !== null ||
  CATEGORIES.some((name) => preferences[name].values?.length);

export const getPreferences = async () =>
  normalizePreferences(
    (await chrome.storage.local.get(PREFERENCES_KEY))[PREFERENCES_KEY],
  );

export const savePreferences = (preferences) =>
  chrome.storage.local.set({ [PREFERENCES_KEY]: preferences });

export const clearPreferences = () =>
  chrome.storage.local.remove(PREFERENCES_KEY);

// ---------- wording ----------

const NAMES = {
  workModel: "prefWorkModel",
  locations: "prefLocations",
  salary: "prefSalary",
  seniority: "prefSeniority",
  contract: "prefContract",
  languages: "prefLanguages",
};
const VALUES = {
  remote: "prefRemote",
  hybrid: "prefHybrid",
  on_site: "prefOnSite",
  intern: "prefIntern",
  junior: "prefJunior",
  mid: "prefMid",
  senior: "prefSenior",
  lead: "prefLead",
  permanent: "prefPermanent",
  fixed_term: "prefFixedTerm",
  freelance: "prefFreelance",
  internship: "prefInternship",
  hour: "prefHour",
  month: "prefMonth",
  year: "prefYear",
  gross: "prefGross",
  net: "prefNet",
};
const STATUS = {
  conflict: "prefConflict",
  unclear: "prefUnclear",
  not_stated: "prefNotStated",
  match: "prefMatch",
};
const STATUS_ORDER = Object.keys(STATUS);

export const categoryName = (kind) => t(NAMES[kind]);
export const valueName = (value) =>
  Object.hasOwn(VALUES, value) ? t(VALUES[value]) : value;

export const languageName = (code) => {
  try {
    return new Intl.DisplayNames([t("localeCode")], { type: "language" }).of(code);
  } catch {
    return code;
  }
};

// ---------- the check ----------

// Lower case without accents, so that "Niš" and "nis" are the same place.
const plain = (text) =>
  String(text)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

// The wanted place as whole words in one of the ad's names for its place.
const samePlace = (wanted, location) => {
  const term = plain(wanted);
  return (
    !!term &&
    [location.name, ...(location.aliases ?? [])].some((name) =>
      ` ${plain(name)} `.includes(` ${term} `),
    )
  );
};

const quotes = (facts) => [...new Set(facts.map((fact) => fact.quote))];

const notStated = () => ({ status: "not_stated", detail: "", quotes: [] });

const checkChoice = ({ values }, fact) => {
  if (!fact?.values?.length) return notStated();
  return {
    status: fact.values.some((value) => values.includes(value))
      ? "match"
      : "conflict",
    detail: fact.values.map(valueName).join(", "),
    quotes: [fact.quote],
  };
};

const checkLanguages = ({ values }, facts) => {
  if (!facts?.length) return notStated();
  const unknown = facts.filter((fact) => !values.includes(fact.code));
  const shown = unknown.length ? unknown : facts;
  return {
    status: unknown.length ? "conflict" : "match",
    detail: shown.map((fact) => languageName(fact.code)).join(", "),
    quotes: quotes(shown),
  };
};

const checkLocations = ({ values }, facts, workModel) => {
  const places = facts.locations ?? [];
  if (!places.length) return notStated();
  const found = places.filter((place) =>
    values.some((wanted) => samePlace(wanted, place)),
  );
  const shown = found.length ? found : places;
  const result = {
    status: found.length ? "match" : "conflict",
    detail: shown.map((place) => place.name).join(", "),
    quotes: quotes(shown),
  };
  // The place matters less for a job that can be done from elsewhere.
  if (
    !found.length &&
    facts.work_model?.values?.includes("remote") &&
    (!workModel.values.length || workModel.values.includes("remote"))
  ) {
    result.status = "unclear";
    result.note = t("prefRemoteOffered");
    result.quotes = [...result.quotes, facts.work_model.quote];
  }
  return result;
};

const amountText = ({ min, max, currency, period, basis }) => {
  const number = (value) => value.toLocaleString(t("localeCode"));
  let range;
  if (min === null || min === undefined) range = t("prefUpTo", number(max));
  else if (max === null || max === undefined) range = t("prefFrom", number(min));
  else range = min === max ? number(min) : `${number(min)}–${number(max)}`;
  return [
    [range, currency].filter(Boolean).join(" "),
    period && valueName(period),
    basis && valueName(basis),
  ]
    .filter(Boolean)
    .join(", ");
};

// Amounts are compared only when currency, period and gross or net all agree.
const checkSalary = (wanted, salary) => {
  if (!salary) return notStated();
  const min = salary.min ?? null;
  const max = salary.max ?? null;
  const result = (status, note) => ({
    status,
    note,
    detail: amountText(salary),
    quotes: [salary.quote],
  });
  const unclear = (key) => result("unclear", t(key));

  if (!salary.currency) return unclear("prefNoCurrency");
  if (salary.currency !== wanted.currency) return unclear("prefOtherCurrency");
  if (!salary.period) return unclear("prefNoPeriod");
  if (salary.period !== wanted.period) return unclear("prefOtherPeriod");
  if (!salary.basis) return unclear("prefNoBasis");
  if (!wanted.basis) return unclear("prefOwnBasis");
  if (salary.basis !== wanted.basis) return unclear("prefOtherBasis");

  if (max !== null && max < wanted.min) return result("conflict");
  if (min !== null && min >= wanted.min) return result("match");
  return unclear("prefMayBeBelow");
};

// One entry per preference that is set: deal-breakers first, then conflicts
// before the rest. `facts` is what the server read from the ad.
export const checkPreferences = (preferences, facts) => {
  const checks = {
    workModel: () => checkChoice(preferences.workModel, facts.work_model),
    locations: () =>
      checkLocations(preferences.locations, facts, preferences.workModel),
    salary: () => checkSalary(preferences.salary, facts.salary),
    seniority: () => checkChoice(preferences.seniority, facts.seniority),
    contract: () => checkChoice(preferences.contract, facts.contract),
    languages: () => checkLanguages(preferences.languages, facts.languages),
  };
  return CATEGORIES.filter((kind) =>
    kind === "salary"
      ? preferences.salary.min !== null
      : preferences[kind].values.length,
  )
    .map((kind) => ({
      kind,
      dealBreaker: preferences[kind].dealBreaker,
      ...checks[kind](),
    }))
    .sort(
      (a, b) =>
        b.dealBreaker - a.dealBreaker ||
        STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status),
    );
};

export const isDealBreakerConflict = (check) =>
  check.dealBreaker && check.status === "conflict";

export const checkLabel = ({ status, dealBreaker }) =>
  `${t(STATUS[status])} · ${t(dealBreaker ? "prefDealBreaker" : "prefNice")}`;

export const checkText = ({ kind, detail, note }) =>
  [detail ? `${categoryName(kind)}: ${detail}` : categoryName(kind), note]
    .filter(Boolean)
    .join(". ");

export const checkQuotes = ({ quotes }) =>
  quotes.map((quote) => t("prefQuote", quote));

export const checkLine = (check) =>
  [`${checkLabel(check)}: ${checkText(check)}`, ...checkQuotes(check)].join(". ");
