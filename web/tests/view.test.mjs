import assert from "node:assert/strict";
import { test } from "node:test";
import { splitRequirements } from "../public/view.js";

test("must-haves and nice-to-haves are ordered missing first", () => {
  const item = (text, importance, status) => ({ text, importance, status, evidence: null });
  const { must, nice } = splitRequirements([
    item("Git", "nice_to_have", "met"),
    item("Docker", "nice_to_have", "missing"),
    item("CI", "must_have", "partial"),
    item("Python", "must_have", "met"),
    item("German", "must_have", "missing"),
  ]);

  assert.deepEqual(must.map(({ text }) => text), ["German", "CI", "Python"]);
  assert.deepEqual(nice.map(({ text }) => text), ["Docker", "Git"]);
});
