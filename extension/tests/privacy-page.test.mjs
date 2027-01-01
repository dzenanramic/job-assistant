import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PUBLIC_PAGE, privacyPage } from "../privacy-page.mjs";

test("the public privacy page matches the extension's", async () => {
  const { html, css } = await privacyPage();
  const hint = "run npm run privacy";
  assert.equal(await readFile(PUBLIC_PAGE, "utf8"), html, hint);
  assert.equal(await readFile(new URL("privacy.css", PUBLIC_PAGE), "utf8"), css, hint);
});
