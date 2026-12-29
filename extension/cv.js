import { t } from "./i18n.js";

export const MAX_CV_FILE_BYTES = 5 * 1024 * 1024;
// Character limits match the backend's limits for cvText (BE-004).
export const MIN_CV_CHARS = 50;
export const MAX_CV_CHARS = 60_000;

// The message is shown to the user as is.
export class CvError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "CvError";
  }
}

// `accept=".pdf"` is only a picker hint, so the file is checked before parsing.
const checkFile = (file) => {
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
    throw new CvError(t("cvNotPdf"));
  }
  if (file.size > MAX_CV_FILE_BYTES) {
    const limit = MAX_CV_FILE_BYTES / (1024 * 1024);
    throw new CvError(t("cvTooBig", limit));
  }
};

// Returns the CV text, or throws a CvError. `extract` turns a file into text.
export const readCv = async (file, extract) => {
  checkFile(file);

  let text;
  try {
    text = (await extract(file)).trim();
  } catch (error) {
    throw new CvError(
      t(error?.name === "PasswordException" ? "cvPassword" : "cvUnreadable"),
      { cause: error },
    );
  }

  if (text.replace(/\s+/g, " ").length < MIN_CV_CHARS) {
    throw new CvError(t("cvScanned"));
  }
  if (text.length > MAX_CV_CHARS) {
    const limit = MAX_CV_CHARS.toLocaleString(t("localeCode"));
    throw new CvError(t("cvTooLong", limit));
  }
  return text;
};
