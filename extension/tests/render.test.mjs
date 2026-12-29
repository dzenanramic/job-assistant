import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { analysisNodes } from "../render.js";
import { NO_REQUIREMENTS } from "../requirements.js";

const { document } = new JSDOM().window;

const draw = (result, options) => {
  const root = document.createElement("div");
  root.append(...analysisNodes(document, result, options));
  return root;
};
const texts = (root, selector) =>
  [...root.querySelectorAll(selector)].map((element) => element.textContent);
const requirement = (text, importance, status, evidence = null) => ({
  text,
  importance,
  status,
  evidence,
});
const many = (count, status, importance = "must_have") =>
  Array.from({ length: count }, (_, i) =>
    requirement(`${status} ${i + 1}`, importance, status),
  );

const base = { score: 40, strengths: [], gaps: [], suggestions: [] };

test("markup in any field is kept as literal text", () => {
  for (const payload of [
    "<img src=x onerror=alert(1)>",
    "<script>alert(1)</script>",
  ]) {
    const root = draw({
      score: payload,
      suggestions: [payload],
      flags: [payload],
      requirements: [
        requirement(payload, "must_have", "met", payload),
        requirement(payload, "must_have", "partial", payload),
      ],
    });

    assert.equal(root.querySelector("img, script"), null);
    assert.deepEqual(texts(root, ".score strong"), [payload]);
    assert.deepEqual(texts(root, ".notice"), [payload]);
    assert.deepEqual(texts(root, ".requirement-text"), [payload, payload]);
    assert.deepEqual(texts(root, "mark"), [payload, payload]);
    assert.deepEqual(texts(root, ".tips p"), [payload]);
  }
});

test("every must-have is a card, missing first, then partly met and met", () => {
  const root = draw({
    ...base,
    requirements: [
      requirement("Python", "must_have", "met", "5 years of Python"),
      requirement("Docker", "nice_to_have", "missing"),
      requirement("CI", "must_have", "partial", "GitLab jobs"),
      requirement("German", "must_have", "missing"),
    ],
  });

  const must = root.querySelector("section");
  assert.deepEqual(texts(must, "h3"), ["Must-haves"]);
  assert.deepEqual(texts(must, ".requirement-text"), ["German", "CI", "Python"]);
  assert.deepEqual(texts(must, ".requirement-status"), [
    "Missing",
    "Partly",
    "Met",
  ]);
  assert.deepEqual(texts(must, ".requirement-evidence"), [
    "Nothing yet",
    "GitLab jobs",
    "5 years of Python",
  ]);
  assert.deepEqual(
    [...must.querySelectorAll(".card")].map((card) => card.classList[2]),
    ["missing", "partial", "met"],
  );
  assert.deepEqual(texts(root, ".counts"), ["1 of 3 must-haves"]);
});

test("a met row is closed and holds its quote; without a quote it does not open", () => {
  const root = draw({
    ...base,
    requirements: [
      requirement("Python", "must_have", "met", "5 years of Python"),
      requirement("English", "must_have", "met"),
    ],
  });
  const [quoted, bare] = root.querySelectorAll(".met-row");

  assert.equal(quoted.querySelector("details").open, false);
  assert.deepEqual(texts(quoted, "summary .requirement-text"), ["Python"]);
  assert.deepEqual(texts(quoted, "summary .requirement-status"), ["Met"]);
  assert.deepEqual(texts(quoted, "mark"), ["5 years of Python"]);
  assert.equal(bare.querySelector("details, summary, mark"), null);
  assert.deepEqual(texts(bare, ".requirement-status"), ["Met"]);
});

test("the score and the flags can be left out", () => {
  const result = {
    ...base,
    flags: ["possible_prompt_injection"],
    requirements: many(1, "met"),
  };
  const root = draw(result, { score: false, flags: false });

  assert.equal(root.querySelector(".score, .bar, .counts, .notice"), null);
  assert.equal(root.querySelectorAll(".card").length, 1);
  // with no score at all, that is still said
  assert.ok(
    texts(draw({ ...base, requirements: [] }, { score: false }), "h3").includes(
      "No score",
    ),
  );
});

test("nice-to-haves are closed behind one row", () => {
  const root = draw({
    ...base,
    requirements: [...many(1, "met"), ...many(2, "missing", "nice_to_have")],
  });
  const nice = root.querySelector("details.nice");

  assert.equal(nice.open, false);
  assert.deepEqual(texts(nice, "summary"), ["Nice to have (2)"]);
  assert.equal(nice.querySelectorAll(".card").length, 2);
});

test("an ad with only nice-to-haves shows them open", () => {
  const root = draw({
    ...base,
    requirements: many(2, "met", "nice_to_have"),
  });

  assert.equal(root.querySelector("details.nice"), null);
  assert.deepEqual(texts(root, "h3"), ["Nice to have"]);
  assert.deepEqual(texts(root, ".counts"), ["2 of 2 nice-to-haves"]);
});

test("the filled share of the bar is the score", () => {
  const root = draw({ ...base, score: 70, requirements: many(1, "met") });
  assert.equal(root.querySelector(".bar span").style.width, "70%");
});

test("tips are one closed row, and can be left out", () => {
  const result = { ...base, suggestions: ["a", "b"] };
  const root = draw(result);
  assert.equal(root.querySelector("details.tips").open, false);
  assert.deepEqual(texts(root, "summary"), ["2 tips"]);
  assert.equal(draw(result, { tips: false }).querySelector(".tips"), null);
  assert.equal(draw(base).querySelector(".tips"), null);
});

test("strengths and gaps are not repeated beside requirements", () => {
  const root = draw({
    ...base,
    strengths: ["S"],
    gaps: ["G"],
    requirements: many(1, "met"),
  });
  assert.ok(!texts(root, "p").includes("S"));
  assert.ok(!texts(root, "p").includes("G"));
});

test("flags come before the score", () => {
  const root = draw({ ...base, flags: ["possible_prompt_injection"] });
  assert.match(root.firstChild.textContent, /prompt injection/);
});

test("no requirements gives a message instead of a score", () => {
  const root = draw({ ...base, score: 0, requirements: [] });

  assert.equal(root.querySelector(".score"), null);
  assert.equal(root.querySelector(".bar"), null);
  assert.ok(texts(root, "h3").includes("No score"));
  assert.ok(texts(root, "p").includes(NO_REQUIREMENTS));
});

test("an older result without requirements keeps strengths and gaps", () => {
  const root = draw({ ...base, strengths: ["Python"], gaps: ["Docker"] });

  assert.deepEqual(texts(root, ".score strong"), ["40"]);
  assert.equal(root.querySelector(".counts"), null);
  assert.ok(!texts(root, "p").includes(NO_REQUIREMENTS));
  assert.deepEqual(texts(root, "h3"), ["What fits", "What is missing"]);
  assert.ok(texts(root, "p").includes("Python"));
  assert.ok(texts(root, "p").includes("Docker"));
});
