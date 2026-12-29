// Interface text comes from _locales/. Chrome picks the locale from the browser's
// language and falls back to `default_locale`. chrome.i18n is read once, when the
// module loads; outside Chrome, node-i18n.mjs provides it.
const i18n = globalThis.chrome?.i18n;

export const t = (key, ...substitutions) =>
  i18n?.getMessage(key, substitutions.map(String)) || key;
