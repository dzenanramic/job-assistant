import assert from "node:assert/strict";
import { test } from "node:test";

import { createApi } from "../public/api.js";

const RESULT = { score: 50, strengths: ["a"], gaps: [], suggestions: ["b"] };

const session = (token) => Response.json({ token, expires_in_seconds: 100 }, { status: 201 });

const fakeApi = (response) => {
  const calls = [];
  const api = createApi("http://server", async (url, options) => {
    if (url.endsWith("/api/v1/session")) return session("t");
    calls.push({ url, options });
    if (response instanceof Error) throw response;
    return response;
  });
  return { api, calls };
};

test("analyze posts to the versioned endpoint and refuses redirects", async () => {
  const { api, calls } = fakeApi(Response.json(RESULT));

  assert.deepEqual(await api.analyze({ text: "job", cv_text: "cv" }), RESULT);
  assert.equal(calls[0].url, "http://server/api/v1/jobs/");
  assert.equal(calls[0].options.redirect, "error");
  assert.deepEqual(JSON.parse(calls[0].options.body), { text: "job", cv_text: "cv" });
});

test("a server error keeps its code and says how long to wait", async () => {
  const { api } = fakeApi(
    Response.json(
      { error: { code: "RATE_LIMITED", message: "Too many requests.", requestId: "x" } },
      { status: 429, headers: { "Retry-After": "30" } },
    ),
  );

  await assert.rejects(api.analyze({}), {
    code: "RATE_LIMITED",
    message: "Too many requests. Try again in 30 seconds.",
  });
});

test("an unreadable success is an error, not an empty result", async () => {
  const { api } = fakeApi(new Response("<html>"));

  await assert.rejects(api.analyze({}), /cannot read/);
});

test("a network failure names the server", async () => {
  const { api } = fakeApi(new TypeError("Failed to fetch"));

  await assert.rejects(api.analyze({}), /Could not reach the server at http:\/\/server/);
});

test("deleting a CV escapes the id and accepts an empty reply", async () => {
  const { api, calls } = fakeApi(new Response(null, { status: 204 }));

  await api.deleteCv("a/b");
  assert.equal(calls[0].url, "http://server/api/v1/cv/a%2Fb");
  assert.equal(calls[0].options.method, "DELETE");
});

test("fetching a job ad sends only its address", async () => {
  const ad = { url: "https://jobs.test/1", title: "Dev", company: null, location: null, text: "ad" };
  const { api, calls } = fakeApi(Response.json(ad));

  assert.deepEqual(await api.fetchJob("https://jobs.test/1"), ad);
  assert.equal(calls[0].url, "http://server/api/v1/analyze-url");
  assert.deepEqual(JSON.parse(calls[0].options.body), { url: "https://jobs.test/1" });
});

test("a refused site keeps the server's advice to paste the text", async () => {
  const error = { code: "URL_SITE_REFUSED", message: "Paste it instead.", requestId: "x" };
  const { api } = fakeApi(Response.json({ error }, { status: 422 }));

  await assert.rejects(api.fetchJob("https://linkedin.com/jobs/view/1"), {
    code: "URL_SITE_REFUSED",
    message: "Paste it instead.",
  });
});

// Issues t1, t2, ... and answers 401 to the tokens in `refused`.
const sessionServer = (refused = []) => {
  const calls = [];
  let issued = 0;
  const api = createApi("http://server", async (url, { headers }) => {
    const token = headers.Authorization?.replace("Bearer ", "");
    calls.push([url.replace("http://server", ""), token]);
    if (url.endsWith("/api/v1/session")) return session(`t${++issued}`);
    return refused.includes(token)
      ? Response.json({ error: { code: "UNAUTHORIZED", message: "No." } }, { status: 401 })
      : Response.json(RESULT);
  });
  return { api, calls };
};

test("a token is fetched without sign-in, reused and renewed with itself", async (context) => {
  const { api, calls } = sessionServer();

  await api.analyze({});
  await api.analyze({});
  const later = Date.now() + 51_000;
  context.mock.method(Date, "now", () => later);
  await api.analyze({});

  assert.deepEqual(calls, [
    ["/api/v1/session", undefined],
    ["/api/v1/jobs/", "t1"],
    ["/api/v1/jobs/", "t1"],
    ["/api/v1/session", "t1"],
    ["/api/v1/jobs/", "t2"],
  ]);
});

test("a refused token is replaced and the request sent once more", async () => {
  const { api, calls } = sessionServer(["t1"]);

  assert.deepEqual(await api.analyze({}), RESULT);
  assert.deepEqual(calls.at(-1), ["/api/v1/jobs/", "t2"]);
  assert.equal(calls.length, 4);
});

test("a server that keeps refusing is reported, without a loop", async () => {
  const { api, calls } = sessionServer(["t1", "t2"]);

  await assert.rejects(api.analyze({}), { code: "UNAUTHORIZED" });
  assert.equal(calls.length, 4);
});

test("a pass key goes with the requests until it is taken back", async () => {
  const plan = { plan: "free", license: "none", allowances: {} };
  const seen = [];
  const paying = createApi("http://server", async (url, options) => {
    if (url.endsWith("/api/v1/session")) return session("t");
    seen.push([url, options.method, options.headers["X-License-Key"]]);
    return Response.json(plan);
  });

  paying.usePass("KEY");
  assert.deepEqual(await paying.plan(), plan);
  paying.usePass("");
  await paying.plan();

  assert.deepEqual(seen, [
    ["http://server/api/v1/plan", "GET", "KEY"],
    ["http://server/api/v1/plan", "GET", undefined],
  ]);
});

test("a server without plans is not an error", async () => {
  const { api } = fakeApi(Response.json({ detail: "Not Found" }, { status: 404 }));

  assert.equal(await api.plan(), null);
});
