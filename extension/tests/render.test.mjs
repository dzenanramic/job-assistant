import assert from "node:assert/strict";
import { test } from "node:test";
import { renderResult } from "../render.js";
import { NO_REQUIREMENTS } from "../requirements.js";

// Minimal DOM stand-in (no dependencies). Any use of innerHTML fails the test.
const fakeElement = (tag) => ({
  tag,
  children: [],
  ownerDocument: { createElement: fakeElement },
  replaceChildren(...nodes) {
    this.children = nodes;
  },
  set innerHTML(_value) {
    throw new Error("innerHTML must not be used for model output");
  },
});

const fakeElements = () => ({
  score: fakeElement("p"),
  requirementsTitle: fakeElement("h3"),
  requirementsNote: fakeElement("p"),
  requirements: fakeElement("ul"),
  strengths: fakeElement("ul"),
  gaps: fakeElement("ul"),
  suggestions: fakeElement("ul"),
  flags: fakeElement("ul"),
});

const LISTS = ["strengths", "gaps", "suggestions", "flags"];

test("markup in any field is kept as literal text", () => {
  for (const payload of [
    "<img src=x onerror=alert(1)>",
    "<script>alert(1)</script>",
  ]) {
    const elements = fakeElements();
    const result = { score: payload };
    for (const name of LISTS) result[name] = [payload];

    renderResult(elements, result);

    assert.equal(elements.score.innerText, payload);
    for (const name of LISTS) {
      const [li, ...rest] = elements[name].children;
      assert.equal(rest.length, 0);
      assert.equal(li.tag, "li");
      assert.equal(li.textContent, payload);
      assert.equal(li.children.length, 0);
    }
  }
});

test("a new result without flags clears the previous flags", () => {
  const elements = fakeElements();
  const result = { score: 1, strengths: [], gaps: [], suggestions: [] };

  renderResult(elements, { ...result, flags: ["old"] });
  renderResult(elements, result);

  assert.deepEqual(elements.flags.children, []);
});

const requirement = (text, importance, status, evidence = null) => ({
  text,
  importance,
  status,
  evidence,
});

const base = { score: 40, strengths: [], gaps: [], suggestions: [] };

const texts = (li) => li.children.map((child) => child.textContent);

test("missing must-haves come first, each with importance and status", () => {
  const elements = fakeElements();

  renderResult(elements, {
    ...base,
    requirements: [
      requirement("Python", "must_have", "met", "5 years of Python"),
      requirement("Docker", "nice_to_have", "missing"),
      requirement("German", "must_have", "missing"),
    ],
  });

  assert.deepEqual(elements.requirements.children.map(texts), [
    ["Missing · Must have", "German"],
    ["Met · Must have", "Python", "From your CV: “5 years of Python”"],
    ["Missing · Nice to have", "Docker"],
  ]);
  assert.equal(elements.requirementsTitle.hidden, false);
  assert.equal(elements.requirementsNote.hidden, true);
});

test("markup in a requirement is kept as literal text", () => {
  const elements = fakeElements();
  const payload = "<img src=x onerror=alert(1)>";

  renderResult(elements, {
    ...base,
    requirements: [requirement(payload, "must_have", "met", payload)],
  });

  const [, text, evidence] = elements.requirements.children[0].children;
  assert.equal(text.textContent, payload);
  assert.equal(evidence.textContent, `From your CV: “${payload}”`);
});

test("no requirements gives a message instead of a score", () => {
  const elements = fakeElements();

  renderResult(elements, { ...base, score: 0, requirements: [] });

  assert.equal(elements.score.innerText, "No score");
  assert.equal(elements.requirementsNote.textContent, NO_REQUIREMENTS);
  assert.equal(elements.requirementsNote.hidden, false);
  assert.deepEqual(elements.requirements.children, []);
});

test("an older result without requirements still renders", () => {
  const elements = fakeElements();
  renderResult(elements, {
    ...base,
    requirements: [requirement("Python", "must_have", "met")],
  });

  renderResult(elements, base);

  assert.equal(elements.score.innerText, 40);
  assert.equal(elements.requirementsTitle.hidden, true);
  assert.equal(elements.requirementsNote.hidden, true);
  assert.deepEqual(elements.requirements.children, []);
});
