// The CV is personal data, so nothing is sent until the user has agreed in the panel.
// What is kept is the server they agreed to: another server needs a new answer.
import { DEFAULT_API_URL } from "./config.js";

export const CONSENT_KEY = "consent";

export const hasConsent = async () =>
  (await chrome.storage.local.get(CONSENT_KEY))[CONSENT_KEY] === DEFAULT_API_URL;

export const giveConsent = () =>
  chrome.storage.local.set({ [CONSENT_KEY]: DEFAULT_API_URL });
