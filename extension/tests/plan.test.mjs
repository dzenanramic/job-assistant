import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { getPlan, sendTextToApi } from "../api.js";
import { createPlan } from "../plan-view.js";
import { saveLicense } from "../plan.js";
import { signedIn } from "./signed-in.mjs";

const realFetch = globalThis.fetch;
const ANALYSIS = { score: 1, strengths: [], gaps: [], suggestions: [] };
const FREE = {
  plan: "free",
  license: "none",
  pass_ends: null,
  allowances: {
    analysis: { remaining: 2, limit: 5 },
    tailor: { remaining: 0, limit: 0 },
    cover_letter: { remaining: 0, limit: 0 },
  },
  period: "week",
  resets_on: "2027-01-04",
  checkout_url: "https://buy.example/pass",
  price: "€7",
  pass_uses: 100,
};
const PRO = {
  ...FREE,
  plan: "pro",
  license: "valid",
  pass_ends: "2027-01-28T10:00:00Z",
  allowances: { ...FREE.allowances, analysis: { remaining: 95, limit: 100 } },
};
const UNLIMITED = { plan: "unlimited", license: "none", allowances: {} };

let disk;
let sent;

beforeEach(() => {
  disk = {};
  sent = [];
  globalThis.chrome = {
    storage: {
      session: signedIn,
      local: {
        get: async (key) => ({ [key]: disk[key] }),
        set: async (items) => Object.assign(disk, items),
        remove: async (key) => delete disk[key],
      },
    },
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const answer = (body, status = 200) => {
  globalThis.fetch = async (url, options) => {
    sent.push({ path: new URL(url).pathname, ...options });
    return new Response(JSON.stringify(body), { status });
  };
};

test("a server that does not charge never gets an install id", async () => {
  answer(UNLIMITED);

  assert.equal((await getPlan()).plan, "unlimited");

  assert.deepEqual(disk, {});
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, "GET");
  assert.equal(sent[0].headers["X-Install-Id"], undefined);
});

test("a server that counts gets the same install id every time", async () => {
  answer(FREE);
  await getPlan();
  answer(ANALYSIS);
  await sendTextToApi("job", "cv");

  assert.match(disk.installId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(
    sent.map(({ path, headers }) => [path, headers["X-Install-Id"]]),
    [
      ["/api/v1/plan", undefined],
      ["/api/v1/plan", disk.installId],
      ["/jobs/", disk.installId],
    ],
  );
});

test("a saved pass key goes with every request", async () => {
  await saveLicense("KEY-12345678");
  answer(ANALYSIS);
  await sendTextToApi("job", "cv");
  assert.equal(sent[0].headers["X-License-Key"], "KEY-12345678");

  await saveLicense("");
  await sendTextToApi("job", "cv");
  assert.equal(sent[1].headers["X-License-Key"], undefined);
});

test("a server without plans is not an error", async () => {
  answer({ detail: "Not Found" }, 404);
  assert.equal(await getPlan(), null);
});

test("a refusal says what to do about it", async () => {
  answer({ error: { code: "FREE_LIMIT_REACHED", message: "x" } }, 402);
  await assert.rejects(sendTextToApi("job", "cv"), /Get a pass, or wait/);
});

const ids = {
  title: "planTitle",
  status: "planStatus",
  usage: "planUsage",
  offer: "planOffer",
  offerTitle: "planOfferTitle",
  uses: "planOfferAnalyses",
  buy: "planBuy",
  form: "planForm",
  key: "planKey",
  use: "planUse",
  remove: "planRemove",
  error: "planError",
};
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

const panel = (load) => {
  const { window } = new JSDOM(
    readFileSync(new URL("../popup.html", import.meta.url), "utf8"),
  );
  const elements = Object.fromEntries(
    Object.entries(ids).map(([name, id]) => [
      name,
      window.document.getElementById(id),
    ]),
  );
  const opened = [];
  const view = createPlan({
    elements,
    load,
    open: (url) => opened.push(url),
    onChange: () => {},
  });
  const submit = async (key) => {
    elements.key.value = key;
    elements.form.dispatchEvent(
      new window.Event("submit", { cancelable: true }),
    );
    await settled();
  };
  return { view, elements, opened, submit };
};

test("the free plan shows what is left and the offer", async () => {
  const { view, elements, opened } = panel(async () => FREE);
  await view.refresh();

  assert.equal(elements.title.textContent, "Free plan");
  assert.match(elements.usage.textContent, /Analyses2 of 5 left/);
  assert.match(elements.usage.textContent, /4 January 2027|January 4, 2027/);
  // features that are not part of the plan are not listed as "0 of 0"
  assert.doesNotMatch(elements.usage.textContent, /Cover letters/);
  assert.equal(elements.offerTitle.textContent, "30-day pass for €7");
  assert.equal(elements.offer.hidden, false);
  assert.equal(elements.remove.hidden, true);

  const widths = [...elements.usage.querySelectorAll(".meter i")].map(
    (fill) => fill.style.width,
  );
  assert.deepEqual(widths, ["100%", "100%", "0%", "0%", "0%"]);

  elements.buy.click();
  assert.deepEqual(opened, ["https://buy.example/pass"]);
});

test("only a web address is opened to pay", async () => {
  const { view, elements, opened } = panel(async () => ({
    ...FREE,
    checkout_url: "javascript:alert(1)",
  }));
  await view.refresh();
  elements.buy.click();
  assert.deepEqual(opened, []);
});

test("a key is saved only once the server accepts it", async () => {
  const load = async (key) => {
    if (key === "GOOD-KEY" || (!key && disk.licenseKey)) return PRO;
    return key ? { ...FREE, license: "invalid" } : FREE;
  };
  const { view, elements, submit } = panel(load);
  await view.refresh();

  await submit("BAD-KEY1");
  assert.match(elements.error.textContent, /not valid/);
  assert.equal(disk.licenseKey, undefined);
  assert.equal(view.current().plan, "free");

  await submit("  GOOD-KEY ");
  assert.equal(disk.licenseKey, "GOOD-KEY");
  assert.equal(elements.error.hidden, true);
  assert.equal(elements.title.textContent, "30-day pass");
  assert.equal(elements.usage.querySelector(".meter i").style.width, "95%");
  assert.match(elements.status.textContent, /Active until .*2027/);
  assert.equal(elements.offer.hidden, true);

  elements.remove.click();
  await settled();
  assert.equal(disk.licenseKey, undefined);
  assert.equal(view.current().plan, "free");
});

test("a pass that ended is explained and can be removed", async () => {
  disk.licenseKey = "OLD-KEY1";
  const { view, elements } = panel(async () => ({
    ...FREE,
    license: "invalid",
  }));
  await view.refresh();

  assert.match(elements.status.textContent, /Pass ended/);
  assert.equal(elements.remove.hidden, false);
  assert.equal(elements.form.hidden, false);
});

test("nothing is shown without plans, and an outage keeps what is known", async () => {
  let reply = async () => UNLIMITED;
  const { view } = panel(() => reply());
  await view.refresh();
  assert.equal(view.current(), null);

  reply = async () => FREE;
  await view.refresh();
  reply = async () => {
    throw new Error("offline");
  };
  await view.refresh();
  assert.equal(view.current(), FREE);
});
