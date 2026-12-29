import assert from "node:assert/strict";
import { test } from "node:test";
import { draftLetter } from "../api.js";
import { getJob, saveJob } from "../jobs.js";
import { createLetter, placeholders } from "../letter.js";
import { emptyLocal, signedIn } from "./signed-in.mjs";

// Minimal DOM stand-in. Any use of innerHTML fails the test.
const fakeElement = (tag) => ({
  tag,
  children: [],
  listeners: {},
  textContent: "",
  value: "",
  ownerDocument: { createElement: fakeElement },
  replaceChildren(...nodes) {
    this.children = nodes;
  },
  addEventListener(name, listener) {
    this.listeners[name] = listener;
  },
  attributes: {},
  prepend() {},
  setAttribute(name, value) {
    this.attributes = { ...this.attributes, [name]: value };
  },
  fire(name) {
    return this.listeners[name]?.();
  },
  set innerHTML(_value) {
    throw new Error("innerHTML must not be used for model output");
  },
});

const DRAFT = "Hello <img src=x>,\n\n[why this company interests you]";
const response = (letter = DRAFT) => ({ letter, removed: [], flagged: [] });

const setup = () => {
  const names = [
    "section", "toggle", "tone", "length", "button", "status", "error", "draft",
    "text", "removed", "removedList", "flagged", "copyButton", "warning",
  ];
  const elements = Object.fromEntries(
    names.map((name) => [name, fakeElement(name)]),
  );
  elements.button.textContent = "Draft cover letter";
  elements.tone.value = "friendly";
  elements.length.value = "short";
  const copied = [];
  const saved = [];
  const letter = createLetter({
    elements,
    copy: async (text) => copied.push(text),
    persist: async (jobKey, text) => saved.push([jobKey, text]),
  });
  const type = async (text) => {
    elements.text.value = text;
    elements.text.fire("input");
    await elements.text.fire("change");
  };
  return { elements, letter, copied, saved, type };
};

const context = (extra = {}) => ({
  key: "a",
  jobKey: "job-a",
  run: async () => response(),
  ...extra,
});

test("the options are sent and the draft is editable text", async () => {
  const { elements, letter, saved } = setup();
  let options;
  letter.show(context({ run: async (o) => ((options = o), response()) }));

  await elements.button.fire("click");

  assert.deepEqual(options, { tone: "friendly", length: "short" });
  assert.equal(elements.text.value, DRAFT);
  assert.equal(elements.draft.hidden, false);
  assert.equal(elements.button.textContent, "Regenerate");
  assert.deepEqual(saved, [["job-a", DRAFT]]);
});

test("the letter is closed until its button is pressed, and for each new job", () => {
  const { elements, letter } = setup();
  letter.show(context());
  assert.equal(elements.toggle.hidden, false);
  assert.equal(elements.section.hidden, true);

  elements.toggle.fire("click");
  assert.equal(elements.section.hidden, false);
  assert.equal(elements.toggle.attributes["aria-expanded"], "true");
  // a redraw of the panel leaves it open
  letter.show(context());
  assert.equal(elements.section.hidden, false);

  letter.close();
  assert.equal(elements.section.hidden, true);
  elements.toggle.fire("click");
  letter.show(context({ key: "b" }));
  assert.equal(elements.section.hidden, true);
  letter.show(null);
  assert.equal(elements.toggle.hidden, true);
});

test("regenerating asks before replacing the user's edits", async () => {
  const { elements, letter, saved, type } = setup();
  let runs = 0;
  letter.show(context({ run: async () => response(`draft ${++runs}`) }));
  await elements.button.fire("click");

  // an untouched draft is replaced at once
  await elements.button.fire("click");
  assert.equal(elements.text.value, "draft 2");

  await type("my words");
  assert.deepEqual(saved.at(-1), ["job-a", "my words"]);
  await elements.button.fire("click");
  assert.equal(runs, 2);
  assert.equal(elements.text.value, "my words");
  assert.equal(
    elements.button.textContent,
    "Click again to replace your edits",
  );

  // looking away withdraws the question
  elements.button.fire("blur");
  await elements.button.fire("click");
  assert.equal(runs, 2);

  await elements.button.fire("click");
  assert.equal(elements.text.value, "draft 3");
});

test("copying with placeholders left shows a warning", async () => {
  const { elements, letter, copied, type } = setup();
  letter.show(context());
  await elements.button.fire("click");

  await elements.copyButton.fire("click");
  assert.deepEqual(copied, [DRAFT]);
  assert.equal(
    elements.warning.textContent,
    "Still to fill in: [why this company interests you]",
  );

  await type("Because I use it.");
  await elements.copyButton.fire("click");
  assert.equal(elements.warning.textContent, "");
  assert.deepEqual(placeholders("[a] and [b c]"), ["[a]", "[b c]"]);
});

test("removed sentences show even when nothing is left", async () => {
  const { elements, letter, saved } = setup();
  letter.show(
    context({
      run: async () => ({ letter: "", removed: ["I know <b>."], flagged: [] }),
    }),
  );

  await elements.button.fire("click");

  assert.equal(elements.draft.hidden, false);
  assert.equal(elements.text.hidden, true);
  assert.equal(elements.removedList.children[0].textContent, "I know <b>.");
  assert.deepEqual(saved, []);
});

test("a saved draft is shown and counts as the user's text", async () => {
  const { elements, letter } = setup();
  letter.show(context({ saved: "kept" }));
  assert.equal(elements.text.value, "kept");

  await elements.button.fire("click");
  assert.equal(elements.text.value, "kept");

  // edited in My jobs
  letter.show(context({ saved: "changed there" }));
  assert.equal(elements.text.value, "changed there");
});

test("a draft goes when the CV is removed, also a late one", async () => {
  const { elements, letter, saved } = setup();
  let finish;
  letter.show(context({ run: () => new Promise((r) => (finish = r)) }));
  const running = elements.button.fire("click");
  assert.equal(elements.text.readOnly, true);
  letter.clear();
  finish(response());
  await running;
  letter.show(context());

  assert.equal(elements.text.value, "");
  assert.equal(letter.draftFor("a"), undefined);
  assert.deepEqual(saved, []);
});

test("a saved job keeps the draft, and only a job with one has it", async () => {
  const data = {};
  globalThis.chrome = {
    ...globalThis.chrome,
    storage: {
      local: {
        get: async (key) => structuredClone({ [key]: data[key] }),
        set: async (values) => Object.assign(data, structuredClone(values)),
      },
    },
  };
  const job = { site: "dzobs", url: "u", title: "t", description: "d" };

  await saveJob({ ...job, key: "a", coverLetter: "Hello" });
  await saveJob({ ...job, key: "b", coverLetter: undefined });

  assert.equal((await getJob("a")).coverLetter, "Hello");
  assert.ok(!("coverLetter" in (await getJob("b"))));
});

test("the request carries no CV quotes and follows no redirect", async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => (globalThis.fetch = realFetch));
  globalThis.chrome = {
    ...globalThis.chrome,
    storage: { local: emptyLocal, session: signedIn, sync: { get: async () => ({}) } },
    permissions: { contains: async () => true },
  };
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, ...options };
    return new Response(JSON.stringify(response()));
  };

  await draftLetter(
    "job",
    "cv",
    [{ text: "Python", importance: "must_have", status: "met", evidence: "q" }],
    { language: "hr", tone: "formal", length: "full" },
  );

  assert.match(request.url, /\/jobs\/cover-letter$/);
  assert.equal(request.redirect, "error");
  assert.deepEqual(JSON.parse(request.body), {
    text: "job",
    cv_text: "cv",
    requirements: [
      { text: "Python", importance: "must_have", status: "met" },
    ],
    language: "hr",
    tone: "formal",
    length: "full",
  });
});
