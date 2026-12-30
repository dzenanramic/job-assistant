import { t } from "./i18n.js";
import { DEFAULT_API_URL } from "./config.js";
import { ensureInstallId, planHeaders } from "./plan.js";

// Analysis chains several model calls, so this is deliberately generous.
const TIMEOUT_MS = 120_000;

// The server's anonymous access token, kept in session storage. Never log it.
const SESSION_KEY = "session";

export class ApiError extends Error {
  // status is undefined when no HTTP response arrived (network error, timeout).
  constructor(message, status) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const parseJson = (raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

// Accepts {error: {message}} and FastAPI's {detail}, where detail is a string,
// an object, or a list of validation errors.
const backendMessage = (body) => {
  const entries = [body?.error?.message ?? body?.detail].flat();

  return entries
    .map((entry) => {
      if (typeof entry === "string") return entry;

      const message = entry?.message ?? entry?.msg;
      if (typeof message !== "string") return "";

      const field = Array.isArray(entry.loc)
        ? entry.loc.filter((part) => part !== "body").join(".")
        : "";
      return field ? `${field}: ${message}` : message;
    })
    .filter(Boolean)
    .join("; ");
};

// The backend's messages are in English, so known codes are worded here instead.
// Other errors, such as INVALID_REQUEST with its field names, keep the backend's.
const ERROR_KEYS = {
  PROMPT_INJECTION: "errPromptInjection",
  PAYLOAD_TOO_LARGE: "errTooLarge",
  RATE_LIMITED: "errRateLimited",
  UPSTREAM_RATE_LIMITED: "errUpstreamBusy",
  UPSTREAM_INVALID_RESPONSE: "errInvalidReply",
  UPSTREAM_ERROR: "errUpstream",
  DAILY_BUDGET_REACHED: "errBudget",
  UPSTREAM_UNAVAILABLE: "errUnavailable",
  UPSTREAM_TIMEOUT: "errTimeout",
  INTERNAL_ERROR: "errInternal",
  UNAUTHORIZED: "errUnauthorized",
  CALLER_BUDGET_REACHED: "errCallerBudget",
  FREE_LIMIT_REACHED: "errFreeLimit",
  FREE_NETWORK_LIMIT_REACHED: "errFreeNetworkLimit",
  FREE_DRAFT_LIMIT_REACHED: "errFreeDraftLimit",
  PRO_REQUIRED: "errProRequired",
  PRO_LIMIT_REACHED: "errProLimit",
  LICENSE_CHECK_UNAVAILABLE: "errLicenseCheck",
};

// Retry-After is either a number of seconds or an HTTP date.
const waitAdvice = (retryAfter) => {
  const seconds = /^\d+$/.test(retryAfter ?? "")
    ? Number(retryAfter)
    : Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000);
  if (!(seconds > 0)) return t("waitMoment");

  if (seconds === 1) return t("waitSecond");
  if (seconds < 120) return t("waitSeconds", seconds);
  if (seconds < 7200) return t("waitMinutes", Math.ceil(seconds / 60));
  return t("waitHours", Math.ceil(seconds / 3600));
};

const httpError = (response, body) => {
  const { status } = response;
  const code = body?.error?.code;
  const detail = Object.hasOwn(ERROR_KEYS, code)
    ? t(ERROR_KEYS[code])
    : backendMessage(body);

  if (status === 429) {
    const advice = waitAdvice(response.headers.get("Retry-After"));
    // that message already asks to wait
    const reason =
      code === "UPSTREAM_RATE_LIMITED" ? "" : detail || t("errRateLimited");
    return new ApiError([reason, advice].filter(Boolean).join(" "), status);
  }

  return new ApiError(detail || t("errHttp", status), status);
};

const isAnalysis = (body) =>
  typeof body?.score === "number" &&
  ["strengths", "gaps", "suggestions"].every((key) => Array.isArray(body[key]));

// One request, given up after `timeoutMs`.
const request = async (
  url,
  path,
  { method = "POST", headers, body },
  timeoutMs,
) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${url}${path}`, {
      method,
      // A redirect could pass the CV on to another server.
      redirect: "error",
      headers,
      body,
      signal: controller.signal,
    });
    return { response, body: parseJson(await response.text()) };
  } catch {
    throw new ApiError(
      controller.signal.aborted
        ? t("apiTimeout", Math.round(timeoutMs / 1000))
        : t("apiUnreachable", url),
    );
  } finally {
    clearTimeout(timer);
  }
};

// The saved token, or a new one from the server: no sign-in. A token is renewed
// half way through its life; `refused` is one the server no longer accepts.
const sessionToken = async (url, timeoutMs, refused) => {
  const { [SESSION_KEY]: saved } = await chrome.storage.session.get(SESSION_KEY);
  // only ever sent back to the server that issued it
  const usable =
    saved?.url === url && saved.token !== refused ? saved : undefined;
  if (usable && Date.now() < usable.renewAt) return usable.token;

  const { response, body } = await request(
    url,
    "/api/v1/session",
    { headers: usable ? { Authorization: `Bearer ${usable.token}` } : {} },
    timeoutMs,
  );
  if (!response.ok) throw httpError(response, body);
  if (typeof body?.token !== "string" || !(body.expires_in_seconds > 0)) {
    throw new ApiError(t("apiUnreadable"), response.status);
  }
  const renewAt = Date.now() + body.expires_in_seconds * 500;
  await chrome.storage.session.set({
    [SESSION_KEY]: { url, token: body.token, renewAt },
  });
  return body.token;
};

// Without a payload it is a GET. `license` is a pass key that is not saved yet.
const callApi = async (path, payload, isExpected, timeoutMs, license) => {
  const url = DEFAULT_API_URL;
  const plan = await planHeaders(license);
  const send = (token) =>
    request(
      url,
      path,
      {
        method: payload ? "POST" : "GET",
        headers: {
          ...plan,
          ...(payload && { "Content-Type": "application/json" }),
          Authorization: `Bearer ${token}`,
        },
        body: payload && JSON.stringify(payload),
      },
      timeoutMs,
    );

  const token = await sessionToken(url, timeoutMs);
  let { response, body } = await send(token);
  // Expired, revoked or the server restarted. Nothing was done, so once more.
  if (response.status === 401) {
    ({ response, body } = await send(
      await sessionToken(url, timeoutMs, token),
    ));
  }

  if (!response.ok) throw httpError(response, body);

  if (!isExpected(body)) {
    throw new ApiError(t("apiUnreadable"), response.status);
  }

  return body;
};

export const sendTextToApi = (
  text,
  cvText,
  { language, timeoutMs = TIMEOUT_MS } = {},
) =>
  // without a language, none is sent and the backend uses English
  callApi(
    "/jobs/",
    // undefined is left out of the body
    { text, cvText, language },
    isAnalysis,
    timeoutMs,
  );

const isTailoring = (body) =>
  Array.isArray(body?.edits) &&
  body.edits.every(
    (edit) =>
      ["original", "suggested", "reason", "requirement"].every(
        (key) => typeof edit?.[key] === "string",
      ) && Array.isArray(edit.flagged),
  ) &&
  Array.isArray(body.missing);

// The backend refuses longer requirement texts.
const MAX_REQUIREMENT_CHARS = 500;

// The quotes from the CV are not needed, so they are not sent back.
const requirementsFor = (requirements) =>
  requirements.map((item) => ({
    text: item.text.slice(0, MAX_REQUIREMENT_CHARS),
    importance: item.importance,
    status: item.status,
  }));

export const tailorCv = (
  text,
  cvText,
  requirements,
  { language, timeoutMs = TIMEOUT_MS } = {},
) =>
  callApi(
    "/jobs/tailor",
    {
      text,
      cv_text: cvText,
      requirements: requirementsFor(requirements),
      language,
    },
    isTailoring,
    timeoutMs,
  );

const isLetter = (body) =>
  typeof body?.letter === "string" &&
  [body.removed, body.flagged].every(
    (list) =>
      Array.isArray(list) && list.every((item) => typeof item === "string"),
  );

export const draftLetter = (
  text,
  cvText,
  requirements,
  { language, tone, length, timeoutMs = TIMEOUT_MS } = {},
) =>
  callApi(
    "/jobs/cover-letter",
    {
      text,
      cv_text: cvText,
      requirements: requirementsFor(requirements),
      language,
      tone,
      length,
    },
    isLetter,
    timeoutMs,
  );

const PLAN_TIMEOUT_MS = 15_000;

const isPlan = (body) =>
  ["unlimited", "free", "pro"].includes(body?.plan) &&
  !!body.allowances &&
  Object.values(body.allowances).every((one) => typeof one?.resets_on === "string");

// What can still be used. `license` tries a pass key without saving it.
// null from a server that is too old to have plans.
export const getPlan = async (license) => {
  const load = () =>
    callApi("/api/v1/plan", undefined, isPlan, PLAN_TIMEOUT_MS, license);
  try {
    const plan = await load();
    // Now it is known to count, so ask again as this installation.
    return plan.plan === "free" && (await ensureInstallId()) ? await load() : plan;
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
};
