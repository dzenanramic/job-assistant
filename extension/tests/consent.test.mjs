import assert from "node:assert/strict";
import { test } from "node:test";
import { CONSENT_KEY, giveConsent, hasConsent } from "../consent.js";

test("consent is asked for, kept, and asked again for another server", async () => {
  const data = {};
  globalThis.chrome = {
    storage: {
      local: {
        get: async (key) => ({ [key]: data[key] }),
        set: async (items) => Object.assign(data, items),
      },
    },
  };

  assert.equal(await hasConsent(), false);
  await giveConsent();
  assert.equal(await hasConsent(), true);

  data[CONSENT_KEY] = "https://other.example";
  assert.equal(await hasConsent(), false);
});
