// chrome.i18n with the English messages, for the tests and build.mjs. It has to be
// loaded before i18n.js.
import { readFileSync } from "node:fs";

const messages = JSON.parse(
  readFileSync(new URL("./_locales/en/messages.json", import.meta.url), "utf8"),
);

globalThis.chrome = {
  ...globalThis.chrome,
  i18n: {
    getMessage: (key, substitutions = []) =>
      (messages[key]?.message ?? "").replace(
        /\$([1-9])/g,
        (_, n) => substitutions[n - 1] ?? "",
      ),
  },
};
