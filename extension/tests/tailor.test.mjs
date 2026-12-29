import assert from "node:assert/strict";
import { test } from "node:test";
import { tailorCv } from "../api.js";
import { createTailor } from "../tailor.js";
import { emptyLocal, signedIn } from "./signed-in.mjs";

// Minimal DOM stand-in. Any use of innerHTML fails the test.
const fakeElement = (tag) => ({
  tag,
  children: [],
  listeners: {},
  textContent: "",
  ownerDocument: { createElement: fakeElement },
  append(...nodes) {
    for (const node of nodes) node.parent = this;
    this.children.push(...nodes);
  },
  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  },
  remove() {
    this.parent.children = this.parent.children.filter((n) => n !== this);
  },
  prepend(...nodes) {
    for (const node of nodes) node.parent = this;
    this.children.unshift(...nodes);
  },
  addEventListener(name, listener) {
    this.listeners[name] = listener;
  },
  setAttribute() {},
  focus() {
    fakeElement.focused = this;
  },
  click() {
    return this.listeners.click?.();
  },
  set innerHTML(_value) {
    throw new Error("innerHTML must not be used for model output");
  },
});

const all = (node) => [node, ...node.children.flatMap(all)];
const texts = (node) => all(node).map((n) => n.textContent);
const find = (node, text) => all(node).find((n) => n.textContent === text);

const PAYLOAD = "<img src=x onerror=alert(1)>";
const response = () => ({
  edits: [
    {
      original: "Built services",
      suggested: PAYLOAD,
      reason: "why",
      requirement: "Python",
      flagged: ["Docker"],
    },
  ],
  missing: ["German"],
});

const setup = () => {
  const elements = Object.fromEntries(
    ["section", "button", "status", "error", "list"].map((name) => [
      name,
      fakeElement(name),
    ]),
  );
  const copied = [];
  const tailor = createTailor({
    elements,
    copy: async (text) => copied.push(text),
  });
  return { elements, tailor, copied };
};

test("an edit is shown before and after, as text, with its flags", async () => {
  const { elements, tailor } = setup();
  tailor.show({ key: "a", run: async () => response() });

  await elements.button.click();

  const shown = texts(elements.list);
  for (const text of ["Built services", PAYLOAD, "why"]) {
    assert.ok(shown.includes(text), text);
  }
  assert.ok(shown.some((text) => text.startsWith("Not in your CV: Docker.")));
  assert.ok(
    shown.includes(
      "Your CV doesn't show “German”. Do you have it? If so, add where.",
    ),
  );
});

test("one click copies an edit, and Dismiss removes it for good", async () => {
  const { elements, tailor, copied } = setup();
  const context = { key: "a", run: async () => response() };
  tailor.show(context);
  await elements.button.click();

  const copy = find(elements.list, "Copy");
  await copy.click();
  assert.deepEqual(copied, [PAYLOAD]);
  // a redraw of the panel keeps the feedback
  tailor.show(context);
  assert.equal(find(elements.list, "Copied"), copy);

  find(elements.list, "Dismiss").click();
  tailor.show(null);
  tailor.show(context);
  assert.ok(!texts(elements.list).includes(PAYLOAD));
  assert.ok(texts(elements.list).includes("No edits to suggest."));
});

test("Tailor is the main button only until there are edits", async () => {
  const { elements, tailor } = setup();
  tailor.show({ key: "a", run: async () => response() });
  assert.equal(elements.button.className, "primary");

  // nothing under the button before it is pressed
  assert.equal(elements.section.hidden, true);
  await elements.button.click();
  assert.equal(elements.section.hidden, false);
  assert.equal(elements.button.className, "");
  find(elements.list, "Dismiss").click();
  assert.equal(elements.button.className, "");
});

test("Dismiss moves the focus to a neighbouring edit, then to the button", async () => {
  const { elements, tailor } = setup();
  const edits = ["a", "b", "c"].map((suggested) => ({
    ...response().edits[0],
    suggested,
  }));
  tailor.show({ key: "a", run: async () => ({ edits, missing: [] }) });
  await elements.button.click();
  const [first, second, third] = all(elements.list).filter(
    (n) => n.textContent === "Copy",
  );
  const dismiss = (index) =>
    all(elements.list).filter((n) => n.textContent === "Dismiss")[index].click();

  dismiss(1);
  assert.equal(fakeElement.focused, third);
  dismiss(1);
  assert.equal(fakeElement.focused, first);
  assert.notEqual(second, third);
  dismiss(0);
  assert.equal(fakeElement.focused, elements.button);
});

test("results belong to their job and go when the CV is removed", async () => {
  const { elements, tailor } = setup();
  tailor.show({ key: "a", run: async () => response() });
  await elements.button.click();

  tailor.show({ key: "b" });
  assert.deepEqual(elements.list.children, []);

  let finish;
  tailor.show({ key: "c", run: () => new Promise((r) => (finish = r)) });
  const running = elements.button.click();
  assert.equal(elements.button.disabled, true);
  tailor.clear();
  finish(response());
  await running;
  tailor.show({ key: "c" });
  assert.deepEqual(elements.list.children, []);
  tailor.show({ key: "a" });
  assert.deepEqual(elements.list.children, []);
});

test("a failure is reported and can be retried", async () => {
  const { elements, tailor } = setup();
  tailor.show({
    key: "a",
    run: async () => {
      throw new Error("busy");
    },
  });

  await elements.button.click();

  assert.equal(elements.error.textContent, "Error: busy");
  assert.equal(elements.button.disabled, false);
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
    return new Response(JSON.stringify({ edits: [], missing: [] }));
  };

  await tailorCv(
    "job",
    "cv",
    [{ text: "x".repeat(600), importance: "must_have", status: "met", evidence: "q" }],
    { language: "hr" },
  );

  assert.match(request.url, /\/jobs\/tailor$/);
  assert.equal(request.redirect, "error");
  const sent = JSON.parse(request.body);
  assert.equal(sent.cv_text, "cv");
  assert.equal(sent.language, "hr");
  assert.deepEqual(sent.requirements, [
    { text: "x".repeat(500), importance: "must_have", status: "met" },
  ]);
});

test("words the CV does not contain are marked in the suggestion", async () => {
  const { elements, tailor } = setup();
  const edit = {
    ...response().edits[0],
    suggested: "Built C++ and Docker services, not Dockerfiles",
    flagged: ["C++", "Docker"],
  };
  tailor.show({ key: "a", run: async () => ({ edits: [edit], missing: [] }) });

  await elements.button.click();

  const marked = all(elements.list).filter((n) => n.className === "unproven");
  assert.deepEqual(marked.map((n) => n.textContent), ["C++", "Docker"]);
  const text = marked[0].parent.children.map((n) => n.textContent).join("");
  assert.equal(text, edit.suggested);
});
