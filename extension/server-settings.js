// The "Server settings" section of the side panel, and the server named in the
// privacy notice.
import "./localize.js";
import { DEFAULT_API_URL } from "./config.js";
import { t } from "./i18n.js";
import {
  URL_KEY,
  describeServer,
  getApiUrl,
  hasAccess,
  normalizeApiUrl,
  releaseAccess,
  requestAccess,
  saveApiUrl,
  testConnection,
} from "./server.js";

const input = document.getElementById("apiUrl");
const saveButton = document.getElementById("saveUrl");
const testButton = document.getElementById("testUrl");
const resetButton = document.getElementById("resetUrl");
const message = document.getElementById("serverMessage");
const serverName = document.getElementById("serverName");

const say = (text, failed = false) => {
  message.textContent = text;
  message.className = failed ? "failed" : "";
};

// The saved address, or undefined if it can't be read or is invalid.
let savedUrl;

const load = async () => {
  try {
    savedUrl = await getApiUrl();
    input.value = savedUrl;
    serverName.textContent = describeServer(savedUrl);
    say(
      (await hasAccess(savedUrl))
        ? ""
        : t("accessMissing"),
      true,
    );
  } catch (error) {
    console.error(error);
    savedUrl = undefined;
    serverName.textContent = t("serverUnknown");
    say(t("addressInvalid"), true);
  }
};

// Validates, then asks for access while still inside the click.
const withAccess = async (value, use) => {
  say("");
  try {
    const url = normalizeApiUrl(value);
    if (!(await requestAccess(url))) {
      say(t("accessDenied"), true);
      return;
    }
    await use(url);
  } catch (error) {
    console.error(error);
    say(error.message, true);
  }
};

const save = (value, done) =>
  withAccess(value, async (url) => {
    const previous = savedUrl;
    await saveApiUrl(url);
    if (previous) await releaseAccess(previous, url);
    await load();
    say(done);
  });

const test = () =>
  withAccess(input.value, async (url) => {
    testButton.disabled = true;
    say(t("testing"));
    try {
      const { ok, message: text } = await testConnection(url);
      say(text, !ok);
    } finally {
      // Access asked for only to test an address that isn't saved.
      if (url !== savedUrl) await releaseAccess(url, savedUrl);
      testButton.disabled = false;
    }
  });

saveButton.addEventListener("click", () => save(input.value, t("saved")));
input.addEventListener("keydown", (event) => {
  if (event.key === "Enter") save(input.value, t("saved"));
});
testButton.addEventListener("click", test);
resetButton.addEventListener("click", () =>
  save(DEFAULT_API_URL, t("resetDone")),
);

// Changed in another window, or synced from another device.
chrome.storage.sync.onChanged.addListener((changes) => {
  if (changes[URL_KEY]) load();
});

load();
