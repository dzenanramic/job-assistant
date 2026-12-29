// Puts the interface text into a page: an element with a data-i18n attribute gets
// the message it names as its text, and data-i18n-label sets its aria-label. Import this before
// any module that reads the page's text.
import { t } from "./i18n.js";

for (const element of document.querySelectorAll("[data-i18n]")) {
  element.textContent = t(element.dataset.i18n);
}
for (const element of document.querySelectorAll("[data-i18n-label]")) {
  element.setAttribute("aria-label", t(element.dataset.i18nLabel));
}
document.documentElement.lang = t("localeCode");
