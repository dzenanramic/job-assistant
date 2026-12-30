// Light or dark, for the panel and the privacy page. "auto" follows the browser.
const THEMES = ["auto", "light", "dark"];
export const THEME_KEY = "theme";

export const applyTheme = (theme) => {
  document.documentElement.style.colorScheme =
    theme === "auto" ? "" : theme;
};

// The stored choice, applied to this page.
export const restoreTheme = async () => {
  let theme = "auto";
  try {
    const stored = (await chrome.storage.local.get(THEME_KEY))[THEME_KEY];
    if (THEMES.includes(stored)) theme = stored;
  } catch (error) {
    console.error(error);
  }
  applyTheme(theme);
  return theme;
};

export const saveTheme = async (theme) => {
  applyTheme(theme);
  try {
    await chrome.storage.local.set({ [THEME_KEY]: theme });
  } catch (error) {
    // It still applies until the panel closes.
    console.error(error);
  }
};
