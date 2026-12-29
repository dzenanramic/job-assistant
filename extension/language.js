// The language of the results, which is separate from the language of the panel.
// Keep the codes in step with `Language` in the backend's schemas.py.
export const LANGUAGES = ["en", "bs", "hr", "sr"];
export const LANGUAGE_KEY = "language";

// The browser's language if results can be written in it, otherwise English.
export const defaultLanguage = (browserLanguage = "") => {
  const code = browserLanguage.split("-")[0].toLowerCase();
  return LANGUAGES.includes(code) ? code : "en";
};

// The user's choice, kept on disk so that it survives a browser restart.
export const getLanguage = async (browserLanguage) => {
  const { [LANGUAGE_KEY]: stored } =
    await chrome.storage.local.get(LANGUAGE_KEY);
  return LANGUAGES.includes(stored) ? stored : defaultLanguage(browserLanguage);
};

export const saveLanguage = (language) =>
  chrome.storage.local.set({ [LANGUAGE_KEY]: language });
