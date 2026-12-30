import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { restoreTheme, saveTheme } from "../theme.js";

test("the chosen theme is kept and applied, and auto leaves it to the browser", async () => {
  const data = {};
  globalThis.document = new JSDOM().window.document;
  globalThis.chrome = {
    storage: {
      local: {
        get: async (key) => ({ [key]: data[key] }),
        set: async (items) => Object.assign(data, items),
      },
    },
  };
  const scheme = () => globalThis.document.documentElement.style.colorScheme;

  assert.equal(await restoreTheme(), "auto");
  assert.equal(scheme(), "");

  await saveTheme("dark");
  assert.equal(scheme(), "dark");
  assert.equal(await restoreTheme(), "dark");

  await saveTheme("auto");
  assert.equal(scheme(), "");

  data.theme = "purple";
  assert.equal(await restoreTheme(), "auto");
});
