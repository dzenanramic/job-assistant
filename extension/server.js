// The backend address: validation, storage, host permission and the connection test.
// Nothing here touches `chrome` at import time, so build.mjs can use it in Node.
import { DEFAULT_API_URL } from "./config.js";
import { t } from "./i18n.js";

export const URL_KEY = "apiUrl";
const HEALTH_TIMEOUT_MS = 10_000;

// Plain http is allowed only here, as the CV would otherwise cross the network
// unencrypted. Keep in step with connect-src and optional_host_permissions in
// manifest.json. CSP has no syntax for [::1].
const LOOPBACK_HOSTS = ["127.0.0.1", "localhost"];

// Returns the base URL without a trailing slash, or throws an Error whose message
// is shown to the user.
export const normalizeApiUrl = (input) => {
  let url;
  try {
    url = new URL(String(input).trim());
  } catch {
    throw new Error(t("urlIncomplete"));
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(t("urlScheme"));
  }
  if (url.protocol === "http:" && !LOOPBACK_HOSTS.includes(url.hostname)) {
    throw new Error(t("urlNeedsHttps"));
  }
  // A wildcard would turn the permission request into one for many hosts.
  if (url.hostname.includes("*")) {
    throw new Error(t("urlWildcard"));
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(t("urlParts"));
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
};

// The match pattern for exactly this URL's scheme, host and port.
export const originPattern = (apiUrl) => {
  const { protocol, host } = new URL(apiUrl);
  return `${protocol}//${host}/*`;
};

// Names the server in the privacy texts.
export const describeServer = (apiUrl) => {
  const { hostname, host } = new URL(apiUrl);
  return LOOPBACK_HOSTS.includes(hostname)
    ? t("serverLocal", host)
    : t("serverRemote", apiUrl);
};

// A stored address that is no longer valid throws instead of falling back to the
// default, so the CV never goes somewhere the user didn't choose.
export const getApiUrl = async () => {
  const { [URL_KEY]: stored } = await chrome.storage.sync.get(URL_KEY);
  return normalizeApiUrl(stored ?? DEFAULT_API_URL);
};

export const hasAccess = (apiUrl) =>
  chrome.permissions.contains({ origins: [originPattern(apiUrl)] });

// Call directly from a click handler: Chrome only prompts during a user gesture.
// Resolves to true at once, without a prompt, if access is already granted.
export const requestAccess = (apiUrl) =>
  chrome.permissions.request({ origins: [originPattern(apiUrl)] });

// Gives up access to a server that is no longer used.
export const releaseAccess = async (apiUrl, keepUrl) => {
  const pattern = originPattern(apiUrl);
  if (keepUrl && pattern === originPattern(keepUrl)) return;
  try {
    await chrome.permissions.remove({ origins: [pattern] });
  } catch {
    // The default server's permission is required and can't be removed.
  }
};

// Stores a normalized URL. The default is not stored, so a build that ships a
// new default reaches users who never chose an address.
export const saveApiUrl = async (apiUrl) => {
  if (apiUrl === normalizeApiUrl(DEFAULT_API_URL)) {
    await chrome.storage.sync.remove(URL_KEY);
  } else {
    await chrome.storage.sync.set({ [URL_KEY]: apiUrl });
  }
};

// Calls GET /health, which sends no user data. Returns { ok, message }.
export const testConnection = async (
  apiUrl,
  { timeoutMs = HEALTH_TIMEOUT_MS } = {},
) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const failed = (message) => ({ ok: false, message });

  try {
    const response = await fetch(`${apiUrl}/health`, {
      signal: controller.signal,
      redirect: "error",
      cache: "no-store",
    });
    if (response.status === 404) {
      return failed(t("health404"));
    }
    if (!response.ok) {
      return failed(t("healthFailed", response.status));
    }
    const body = await response.json().catch(() => undefined);
    if (typeof body?.status !== "string") {
      return failed(t("healthUnexpected"));
    }
    return { ok: true, message: t("healthOk", body.status) };
  } catch {
    return failed(
      controller.signal.aborted
        ? t("healthTimeout", Math.round(timeoutMs / 1000))
        : t("healthUnreachable"),
    );
  } finally {
    clearTimeout(timer);
  }
};
