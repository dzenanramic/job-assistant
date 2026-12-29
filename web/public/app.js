import { ApiError, createApi } from "./api.js";
import { byId, renderResult } from "./view.js";

// The server's defaults; it enforces them and is the authority.
const MIN_JOB_CHARS = 20;
const MIN_CV_CHARS = 50;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const apiUrl = /** @type {HTMLMetaElement} */ (document.querySelector('meta[name="api-url"]'));
const api = createApi(apiUrl.content);

const fields = /** @type {HTMLFieldSetElement} */ (byId("fields"));
const job = /** @type {HTMLTextAreaElement} */ (byId("job"));
const cv = /** @type {HTMLTextAreaElement} */ (byId("cv"));
const cvFile = /** @type {HTMLInputElement} */ (byId("cvFile"));
const language = /** @type {HTMLSelectElement} */ (byId("language"));

// The uploaded CV, held only in this variable.
/** @type {string | null} */
let cvId = null;

/**
 * @param {string} id
 * @param {string} message empty hides the box
 */
const showError = (id, message) => {
  byId(id).textContent = message;
  byId(id).hidden = !message;
};

/** @param {unknown} error */
const describe = (error) =>
  error instanceof ApiError ? error.message : "Something went wrong. Please try again.";

/** @param {"empty" | "loading" | "result"} state */
const showState = (state) => {
  for (const id of ["empty", "loading", "result"]) byId(id).hidden = id !== state;
};

/** @param {boolean} busy */
const setBusy = (busy) => {
  fields.disabled = busy;
};

const forgetCv = () => {
  // best effort: the server drops it after an hour in any case
  if (cvId) api.deleteCv(cvId).catch(() => {});
  cvId = null;
  byId("cvUploaded").hidden = true;
  byId("cvPaste").hidden = false;
};

const jobUrl = /** @type {HTMLInputElement} */ (byId("jobUrl"));

// What the last fetched page said about the ad, for as long as its text is unchanged.
/** @type {import("./api.js").JobUrlResponse | null} */
let fetched = null;

const fetchJob = async () => {
  showError("jobError", "");
  showError("error", "");
  const url = jobUrl.value.trim();
  if (!/^https?:\/\/\S+$/i.test(url)) {
    jobUrl.focus();
    return showError("jobError", "Enter an address that starts with http:// or https://.");
  }

  setBusy(true);
  byId("jobStatus").textContent = "Reading the page…";
  try {
    fetched = await api.fetchJob(url);
    job.value = fetched.text;
    const name = [fetched.title, fetched.company].filter(Boolean).join(", ");
    byId("jobStatus").textContent =
      `${name ? `Got: ${name}. ` : "Got the ad. "}Read the text below over before you press Analyze.`;
  } catch (error) {
    byId("jobStatus").textContent = "";
    showError("jobError", describe(error));
  } finally {
    setBusy(false);
  }
};

byId("fetchJob").addEventListener("click", fetchJob);
// Enter here means "get the ad", not "analyze"
jobUrl.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  fetchJob();
});

/** @param {string} text */
const jobField = (text) => {
  // the textarea turns CRLF into LF
  if (fetched?.text.replace(/\r\n?/g, "\n") !== text) return { description: text };
  const { title, company, location, url } = fetched;
  return { title, company, location, url: url.length <= 2000 ? url : null, description: text };
};

byId("cvRemove").addEventListener("click", () => {
  forgetCv();
  byId("cvStatus").textContent = "CV removed.";
  cv.focus();
});

cvFile.addEventListener("change", async () => {
  const file = cvFile.files?.[0];
  cvFile.value = ""; // so that choosing the same file again is a change
  if (!file) return;

  showError("cvError", "");
  showError("error", "");
  if (!/\.(pdf|docx)$/i.test(file.name)) return showError("cvError", "Choose a PDF or DOCX file.");
  if (file.size > MAX_FILE_BYTES) return showError("cvError", "The file is too large: the limit is 5 MB.");

  setBusy(true);
  byId("cvStatus").textContent = `Reading ${file.name}…`;
  try {
    const uploaded = await api.uploadCv(file);
    cvId = uploaded.cv_id;
    cv.value = "";
    byId("cvSummary").textContent = `${file.name}: ${uploaded.chars.toLocaleString("en")} characters read.`;
    byId("cvPreview").textContent = `Starts with: ${uploaded.text.slice(0, 200)}`;
    byId("cvUploaded").hidden = false;
    byId("cvPaste").hidden = true;
    byId("cvStatus").textContent = "CV read. Check that the start looks right.";
  } catch (error) {
    byId("cvStatus").textContent = "";
    showError("cvError", describe(error));
  } finally {
    setBusy(false);
  }
});

byId("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  showError("error", "");
  showError("cvError", "");

  const text = job.value;
  if (text.trim().length < MIN_JOB_CHARS) {
    job.focus();
    return showError("error", `Paste the job ad first (at least ${MIN_JOB_CHARS} characters).`);
  }
  if (!cvId && cv.value.trim().length < MIN_CV_CHARS) {
    cv.focus();
    return showError("error", `Paste your CV (at least ${MIN_CV_CHARS} characters) or upload it.`);
  }

  setBusy(true);
  byId("analyze").textContent = "Analyzing…";
  byId("status").textContent = "Analyzing. This can take a minute.";
  showState("loading");
  byId("loading").scrollIntoView({ block: "nearest" });
  try {
    const result = await api.analyze({
      job: jobField(text),
      ...(cvId ? { cv_id: cvId } : { cv_text: cv.value }),
      language: /** @type {"en" | "bs" | "hr" | "sr"} */ (language.value),
    });
    renderResult(result);
    showState("result");
    byId("status").textContent = "Analysis ready.";
    byId("results").scrollIntoView();
  } catch (error) {
    showState("empty");
    byId("status").textContent = "";
    if (error instanceof ApiError && error.code === "CV_NOT_FOUND") {
      cvId = null;
      forgetCv();
      byId("cvStatus").textContent = "";
      showError("error", "Your uploaded CV has expired. Upload it again.");
    } else {
      showError("error", describe(error));
    }
    byId("error").scrollIntoView({ block: "nearest" });
  } finally {
    setBusy(false);
    byId("analyze").textContent = "Analyze";
  }
});
