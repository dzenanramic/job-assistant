import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { emptyLocal } from "./signed-in.mjs";
import { sendTextToApi } from "../api.js";

const SERVER = "https://job.dzelog.com";
const ANALYSIS = { score: 1, strengths: [], gaps: [], suggestions: [] };
const realFetch = globalThis.fetch;
let stored;
let requests;
let issued;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status });

// A server that issues t1, t2, ... and refuses the tokens in `refused`.
const serve = (refused = []) => {
  globalThis.fetch = async (url, { headers }) => {
    const token = headers.Authorization?.replace("Bearer ", "");
    requests.push([url.replace(SERVER, ""), token]);
    if (url.endsWith("/api/v1/session")) {
      issued += 1;
      return json({ token: `t${issued}`, expires_in_seconds: 100 }, 201);
    }
    return refused.includes(token)
      ? json({ error: { code: "UNAUTHORIZED", message: "no" } }, 401)
      : json(ANALYSIS);
  };
};

beforeEach(() => {
  stored = {};
  requests = [];
  issued = 0;
  globalThis.chrome = {
    storage: {
      local: emptyLocal,
      sync: { get: async () => ({}) },
      session: {
        get: async (key) => structuredClone({ [key]: stored[key] }),
        set: async (items) => Object.assign(stored, structuredClone(items)),
      },
    },
    permissions: { contains: async () => true },
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("a token is fetched without sign-in, saved and reused", async () => {
  serve();

  await sendTextToApi("job", "cv");
  await sendTextToApi("job", "cv");

  assert.deepEqual(requests, [
    ["/api/v1/session", undefined],
    ["/jobs/", "t1"],
    ["/jobs/", "t1"],
  ]);
  assert.equal(stored.session.token, "t1");
});

test("an old token is renewed by sending it", async (context) => {
  serve();
  await sendTextToApi("job", "cv");
  const later = Date.now() + 51_000;
  context.mock.method(Date, "now", () => later);
  requests = [];

  await sendTextToApi("job", "cv");

  assert.deepEqual(requests, [
    ["/api/v1/session", "t1"],
    ["/jobs/", "t2"],
  ]);
});

test("a refused token is replaced and the request sent once more", async () => {
  serve(["t1"]);

  assert.deepEqual(await sendTextToApi("job", "cv"), ANALYSIS);
  assert.deepEqual(requests, [
    ["/api/v1/session", undefined],
    ["/jobs/", "t1"],
    ["/api/v1/session", undefined],
    ["/jobs/", "t2"],
  ]);
});

test("a server that keeps refusing is reported, without a loop", async () => {
  serve(["t1", "t2"]);

  await assert.rejects(sendTextToApi("job", "cv"), /access token/);
  assert.equal(requests.length, 4);
});

test("a token is never sent to another server", async () => {
  serve();
  stored.session = {
    url: "https://other.example",
    token: "theirs",
    renewAt: Infinity,
  };

  await sendTextToApi("job", "cv");

  assert.ok(requests.every(([, token]) => token !== "theirs"));
});

test("a refused new token says how long to wait", async () => {
  globalThis.fetch = async () =>
    new Response("", { status: 429, headers: { "Retry-After": "30" } });

  await assert.rejects(sendTextToApi("job", "cv"), /wait 30 seconds/);
});
