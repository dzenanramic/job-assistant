import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CvError,
  MAX_CV_CHARS,
  MAX_CV_FILE_BYTES,
  MIN_CV_CHARS,
  readCv,
} from "../cv.js";

const pdf = { name: "cv.pdf", type: "application/pdf", size: 1000 };
const returns = (text) => async () => text;

const failsWith = (file, extract, message) =>
  assert.rejects(readCv(file, extract), (error) => {
    assert.ok(error instanceof CvError);
    assert.match(error.message, message);
    return true;
  });

const mustNotParse = async () => assert.fail("the file must not be parsed");

test("text within the limits is returned trimmed", async () => {
  for (const length of [MIN_CV_CHARS, MAX_CV_CHARS]) {
    const text = "a".repeat(length);
    assert.equal(await readCv(pdf, returns(`  ${text}\n`)), text);
  }
});

test("the type is accepted by either MIME type or extension", async () => {
  const text = "a".repeat(MIN_CV_CHARS);
  for (const file of [
    { ...pdf, type: "" },
    { ...pdf, name: "CV.PDF", type: "" },
    { ...pdf, name: "cv" },
  ]) {
    assert.equal(await readCv(file, returns(text)), text);
  }
});

test("other file types and oversized files are refused unparsed", async () => {
  await failsWith(
    { ...pdf, name: "cv.docx", type: "application/msword" },
    mustNotParse,
    /Only PDF/,
  );
  await failsWith(
    { ...pdf, size: MAX_CV_FILE_BYTES + 1 },
    mustNotParse,
    /too large.*5 MB/,
  );
});

test("parser failures become readable messages", async () => {
  for (const [name, message] of [
    ["InvalidPDFException", /could not be read/],
    ["PasswordException", /password-protected/],
  ]) {
    const extract = async () => {
      throw Object.assign(new Error("pdf.js internals"), { name });
    };
    await failsWith(pdf, extract, message);
  }
});

test("too little or too much text is refused", async () => {
  for (const text of ["", " \n\n ", `a${" ".repeat(100)}b`]) {
    await failsWith(pdf, returns(text), /scanned/);
  }
  await failsWith(pdf, returns("a".repeat(MAX_CV_CHARS + 1)), /too much text/);
});
