// Writes ../web/public/privacy.html: privacy.html with its English text filled in, for the
// public address that a store listing asks for. Run `npm run privacy` after changing either.
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import process from "node:process";
import { JSDOM } from "jsdom";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
export const PUBLIC_PAGE = new URL("../web/public/privacy.html", import.meta.url);

export const privacyPage = async () => {
  const messages = JSON.parse(await read("_locales/en/messages.json"));
  const dom = new JSDOM(await read("privacy.html"));
  const { document } = dom.window;
  for (const element of document.querySelectorAll("[data-i18n]")) {
    element.textContent = messages[element.dataset.i18n].message;
    element.removeAttribute("data-i18n");
  }
  // The server's pages take styles from files only, and this one needs no script.
  document.querySelector("script").remove();
  const style = document.querySelector("style");
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "privacy.css";
  const css = style.textContent;
  style.replaceWith(link);
  return { html: `${dom.serialize()}\n`, css };
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { html, css } = await privacyPage();
  await writeFile(PUBLIC_PAGE, html);
  await writeFile(new URL("privacy.css", PUBLIC_PAGE), css);
}
