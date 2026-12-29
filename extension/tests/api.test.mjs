import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { ApiError, sendTextToApi } from "../api.js";
import { emptyLocal, signedIn } from "./signed-in.mjs";

globalThis.chrome = {
  storage: { local: emptyLocal, session: signedIn, sync: { get: async () => ({}) } },
  permissions: { contains: async () => true },
};

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const respond = (status, body, headers) => {
  globalThis.fetch = async () => new Response(body, { status, headers });
};

const failsWith = async (status, message, options) => {
  await assert.rejects(sendTextToApi("job", "cv", options), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, status);
    assert.match(error.message, message);
    return true;
  });
};

test("a successful analysis is returned", async () => {
  const analysis = { score: 70, strengths: [], gaps: [], suggestions: [] };
  respond(200, JSON.stringify(analysis));

  assert.deepEqual(await sendTextToApi("job", "cv"), analysis);
});

test("the backend's message is taken from every error shape", async () => {
  for (const [body, message] of [
    [{ detail: "Security check failed" }, /^Security check failed$/],
    [
      {
        detail: [
          { loc: ["body", "cvText"], msg: "Field required" },
          { loc: ["body", "text"], msg: "Too long" },
        ],
      },
      /^cvText: Field required; text: Too long$/,
    ],
    [{ detail: { message: "Model unavailable" } }, /^Model unavailable$/],
    [{ error: { code: "X", message: "Bad upstream" } }, /^Bad upstream$/],
    [{}, /HTTP 422/],
  ]) {
    respond(422, JSON.stringify(body));
    await failsWith(422, message);
  }
});

test("a non-JSON error body does not surface a parse error", async () => {
  respond(503, "<html>Service Unavailable</html>");
  await failsWith(503, /^The analysis service failed \(HTTP 503\)\.$/);
});

test("429 reports how long to wait", async () => {
  for (const [retryAfter, message] of [
    ["1", /wait 1 second and/],
    ["30", /wait 30 seconds and/],
    ["600", /wait 10 minutes and/],
    ["86400", /wait 24 hours and/],
    [new Date(Date.now() + 45_000).toUTCString(), /wait 4[456] seconds and/],
    ["soon", /wait a moment and/],
  ]) {
    respond(429, "", { "Retry-After": retryAfter });
    await failsWith(429, message);
  }

  respond(429, "");
  await failsWith(429, /wait a moment and/);
});

test("an unusable 200 body is an error", async () => {
  for (const body of ["not json", "{}", "null", '{"detail":"oops"}']) {
    respond(200, body);
    await failsWith(200, /unreadable response/);
  }
});

test("a network failure is reported as an unreachable service", async () => {
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  await failsWith(undefined, /^Can't reach the analysis service/);
});

test("a hung request times out", async () => {
  globalThis.fetch = (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
    });
  await failsWith(undefined, /timed out/, { timeoutMs: 20 });
});
