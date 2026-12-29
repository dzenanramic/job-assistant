import { MIN_JOB_CHARS, adapterById } from "./adapters.js";
import { t } from "./i18n.js";

export { MIN_JOB_CHARS };

// Character counts of the extracted job text.
export const LONG_JOB_CHARS = 15_000;
// Matches the backend's limit for `text`.
export const MAX_JOB_CHARS = 60_000;

// The message is shown to the user as is.
export class ExtractError extends Error {
  constructor(message) {
    super(message);
    this.name = "ExtractError";
  }
}

// The ad's text on a site, by the site's adapter (see adapters.js).
export const normalizeText = (text, site, mainText = "") => {
  const adapter = adapterById(site);
  if (!adapter) return { text: "", strategy: "unknown-site" };
  const { listing, strategy } = adapter.toListing({ text, mainText });
  return { text: listing.description, strategy };
};

// Takes what extractText returned. Returns { text, strategy, warnings, listing },
// or throws an ExtractError when the text should not be analyzed.
export const prepareJobText = ({ site, url, ...page }) => {
  const { listing, strategy } = adapterById(site.id).toListing(page, url);
  const text = listing.description;
  const { length } = text;
  console.log(
    `Job text extraction: adapter=${site.id} strategy=${strategy} chars=${length}`,
  );

  if (strategy === "no-match") {
    throw new ExtractError(t("adNotFound", site.name));
  }
  if (length < MIN_JOB_CHARS) {
    throw new ExtractError(t("adTooShort"));
  }
  if (length > MAX_JOB_CHARS) {
    throw new ExtractError(t("adTooLong"));
  }

  const warnings = [];
  if (strategy !== "markers" && strategy !== "selectors") {
    warnings.push(t("layoutWarning", site.name));
  }
  if (length > LONG_JOB_CHARS) {
    warnings.push(t("longWarning"));
  }
  return { text, strategy, warnings, listing };
};
