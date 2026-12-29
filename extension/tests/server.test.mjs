import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { sendTextToApi } from "../api.js";
import {
  describeServer,
  getApiUrl,
  normalizeApiUrl,
  originPattern,
  saveApiUrl,
  testConnection,
} from "../server.js";
import { signedIn } from "./signed-in.mjs";

const realFetch = globalThis.fetch;
let stored;
let allowed;
let requests;

beforeEach(() => {
  stored = {};
  allowed = true;
  requests = [];
  globalThis.chrome = {
    storage: {
      session: signedIn,
      sync: {
        get: async () => ({ ...stored }),
        set: async (items) => Object.assign(stored, items),
        remove: async (key) => delete stored[key],
      },
    },
    permissions: { contains: async () => allowed },
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const respond = (status, body) => {
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return new Response(body, { status });
  };
};

test("addresses are validated and normalized", () => {
  for (const [input, expected] of [
    [" https://jobs.example.com/ ", "https://jobs.example.com"],
    ["https://example.com:8443/api//", "https://example.com:8443/api"],
    ["http://localhost:9000", "http://localhost:9000"],
    ["http://127.0.0.1:8000", "http://127.0.0.1:8000"],
  ]) {
    assert.equal(normalizeApiUrl(input), expected);
  }
  for (const [input, message] of [
    ["", /full address/],
    ["jobs example", /full address/],
    ["ftp://example.com", /http:\/\/ or https/],
    ["http://example.com", /Use https/],
    ["http://192.168.1.5:8000", /Use https/],
    ["http://127.0.0.1.example.com", /Use https/],
    ["http://[::1]:8000", /Use https/],
    ["https://*.example.com", /contain \*/],
    ["https://user:pw@example.com", /can't contain/],
    ["https://example.com/?a=1", /can't contain/],
    ["https://example.com/#a", /can't contain/],
  ]) {
    assert.throws(() => normalizeApiUrl(input), message, input);
  }
});

test("permission patterns and server names follow the address", () => {
  assert.equal(originPattern("https://a.example:8443/api"), "https://a.example:8443/*");
  assert.match(describeServer("http://localhost:9000"), /on your computer \(localhost:9000\)/);
  assert.match(describeServer("https://a.example"), /at https:\/\/a\.example$/);
});

test("the default is used until another address is saved", async () => {
  assert.equal(await getApiUrl(), "http://127.0.0.1:8000");
  await saveApiUrl("https://a.example");
  assert.equal(await getApiUrl(), "https://a.example");
  await saveApiUrl("http://127.0.0.1:8000");
  assert.deepEqual(stored, {});
});

test("the CV is sent to the saved address, without following redirects", async () => {
  stored.apiUrl = "https://a.example/api";
  const session = { url: stored.apiUrl, token: "a", renewAt: Infinity };
  globalThis.chrome.storage.session = { get: async () => ({ session }) };
  respond(200, JSON.stringify({ score: 1, strengths: [], gaps: [], suggestions: [] }));
  await sendTextToApi("job", "cv");
  assert.equal(requests[0].url, "https://a.example/api/jobs/");
  assert.equal(requests[0].options.redirect, "error");
});

test("nothing is sent without permission or to an invalid saved address", async () => {
  respond(200, "{}");
  allowed = false;
  stored.apiUrl = "https://a.example";
  await assert.rejects(sendTextToApi("job", "cv"), /hasn't allowed access/);
  allowed = true;
  stored.apiUrl = "http://a.example";
  await assert.rejects(sendTextToApi("job", "cv"), /can't be used/);
  assert.equal(requests.length, 0);
});

test("the connection test reports what happened", async () => {
  for (const [status, body, ok, message] of [
    [200, '{"status":"ok"}', true, /^Connected\. Server status: ok$/],
    [200, "<html></html>", false, /not like a Job Assistant/],
    [404, "", false, /no \/health endpoint/],
    [503, "", false, /HTTP 503/],
  ]) {
    respond(status, body);
    const result = await testConnection("https://a.example");
    assert.equal(result.ok, ok);
    assert.match(result.message, message);
  }
  assert.equal(requests[0].url, "https://a.example/health");

  globalThis.fetch = async () => {
    throw new TypeError("fetch failed");
  };
  assert.match((await testConnection("https://a.example")).message, /Couldn't connect/);

  globalThis.fetch = (url, { signal }) =>
    new Promise((resolve, reject) => signal.addEventListener("abort", reject));
  assert.match(
    (await testConnection("https://a.example", { timeoutMs: 10 })).message,
    /No answer/,
  );
});

test("a build ships another default with its host permission", () => {
  const dir = mkdtempSync(join(tmpdir(), "build-"));
  const out = join(dir, "dist");
  try {
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL("../build.mjs", import.meta.url)), out],
      { env: { JOB_ASSISTANT_API_URL: "https://jobs.example.com/" } },
    );
    assert.match(readFileSync(join(out, "config.js"), "utf8"), /"https:\/\/jobs\.example\.com"/);
    const { host_permissions } = JSON.parse(readFileSync(join(out, "manifest.json")));
    assert.ok(host_permissions.includes("https://jobs.example.com/*"));
    assert.ok(!host_permissions.includes("http://127.0.0.1:8000/*"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
