// Extraction from the files in fixtures/. All of them are synthetic: the HTML
// pages were written for these tests and are not saved from the real sites.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { adapterFor } from "../adapters.js";
import { extractText } from "../chrome-utils.js";
import { readCv } from "../cv.js";
import { extractPdfText } from "../file-utils.js";
import * as pdfjsLib from "../lib/pdf.mjs";
import { prepareJobText } from "../text-utils.js";

// file-utils.js points at the worker relative to popup.html; Node resolves it
// relative to lib/pdf.mjs instead.
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "../lib/pdf.worker.mjs",
  import.meta.url,
).href;

const fixture = (name) =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url));

// jsdom has no layout and so no innerText. This approximates it: hidden elements
// are left out, block elements start a new line and whitespace is collapsed.
const BLOCKS =
  /^(address|article|aside|button|div|dl|dt|dd|footer|h[1-6]|header|li|main|nav|ol|p|section|table|tr|ul)$/i;
const SKIPPED = /^(script|style|noscript|template)$/i;
const rawText = (node) => {
  if (node.nodeType === 3) return node.data.replace(/\s+/g, " ");
  if (node.nodeType !== 1 || node.hidden || SKIPPED.test(node.tagName)) return "";
  const inner = [...node.childNodes].map(rawText).join("");
  return BLOCKS.test(node.tagName) ? `\n${inner}\n` : inner;
};
const innerText = (node) => rawText(node).replace(/ *\n\s*/g, "\n").trim();

// Runs the real extension code on a fixture: the function it would inject into
// the tab is run against the parsed page.
const extract = async (t, html, url) => {
  const { window } = new JSDOM(html, { url });
  Object.defineProperty(window.HTMLElement.prototype, "innerText", {
    get() {
      return innerText(this);
    },
  });

  const tab = { id: 1, url };
  const { chrome } = globalThis;
  globalThis.chrome = {
    ...chrome,
    tabs: { get: async () => tab },
    scripting: {
      executeScript: async ({ func, args }) => {
        globalThis.document = window.document;
        try {
          // Rebuilt from its source, as Chrome does, so it can use nothing else.
          return [{ result: new Function(`return (${func})`)()(...args) }];
        } finally {
          delete globalThis.document;
        }
      },
    },
  };
  t.after(() => (globalThis.chrome = chrome));
  t.mock.method(console, "log", () => {});

  const page = await extractText(tab);
  return { page, job: prepareJobText(page) };
};

const lines = (...parts) => parts.join("\n");

const DZOBS_AD = lines(
  "Backend programer",
  "Izmišljena firma Primjer traži programera za razvoj internih servisa.",
  "Tri godine iskustva sa Pythonom i FastAPI-jem",
  "Dobro poznavanje PostgreSQL baze i Dockera",
  "Navika pisanja automatskih testova",
  "Nudimo rad od kuće i godišnji budžet za edukaciju.",
);

test("Dzobs: the ad is extracted without header or footer", async (t) => {
  const { job } = await extract(
    t,
    fixture("dzobs.html"),
    "https://dzobs.com/posao/backend-programer",
  );

  assert.equal(job.strategy, "markers");
  assert.equal(job.text, DZOBS_AD);
  assert.deepEqual(job.warnings, []);
});

test("Dzobs: without its markers only the main content is used", async (t) => {
  const html = String(fixture("dzobs.html")).replace(/Objavi oglas|Prijavi se/g, "");

  const { job } = await extract(t, html, "https://dzobs.com/posao/backend-programer");

  assert.equal(job.strategy, "main-content");
  assert.equal(job.text, DZOBS_AD);
  assert.equal(job.warnings.length, 1);
});

// LinkedIn has a start marker only; the main content closes the other side.
test("LinkedIn: the text from the ad's heading on, and the selected job's title", async (t) => {
  const { page, job } = await extract(
    t,
    fixture("linkedin.html"),
    "https://www.linkedin.com/jobs/search/?currentJobId=1111111111",
  );

  assert.equal(page.jobTitle, "Backend Developer");
  assert.equal(job.strategy, "markers");
  assert.equal(
    job.text,
    lines(
      "Example Widgets is a fictional company looking for a backend developer.",
      "Three years of experience with Python and FastAPI",
      "Good knowledge of PostgreSQL and Docker",
      "Comfortable writing automated tests",
      "We offer remote work and a yearly learning budget.",
    ),
  );
});

// HelloWorld has an end marker only; the main content closes the other side.
test("HelloWorld: the text up to the company profile link", async (t) => {
  const { job } = await extract(
    t,
    fixture("helloworld.html"),
    "https://www.helloworld.rs/posao/backend-developer/1",
  );

  assert.equal(job.strategy, "markers");
  assert.equal(
    job.text,
    lines(
      "Backend developer",
      "Izmišljena firma Primer traži programera za razvoj internih servisa.",
      "Tri godine iskustva sa Python i FastAPI tehnologijama",
      "Dobro poznavanje PostgreSQL baze i Docker alata",
      "Navika pisanja automatskih testova",
      "Nudimo rad od kuće i godišnji budžet za edukaciju.",
    ),
  );
});

// The ad's own element, where the site has a selector for it.
const AD_BODY = "Fictional ad text about Python, FastAPI and testing. ".repeat(6).trim();

test("LinkedIn: the ad's own element is used, under the selected job's title", async (t) => {
  const html = String(fixture("linkedin.html")).replace(
    /<article>[\s\S]*<\/article>/,
    `<div class="jobs-description__content"><div id="job-details"><h2>About the job</h2><p>${AD_BODY}</p></div></div><p>About the company</p>`,
  );

  const { job } = await extract(
    t,
    html,
    "https://www.linkedin.com/jobs/search/?currentJobId=1111111111",
  );

  assert.equal(job.strategy, "selectors");
  assert.equal(job.text, lines("Backend Developer", AD_BODY));
  assert.deepEqual(job.warnings, []);
});

test("HelloWorld: without a main element the ad's own element leaves out navigation", async (t) => {
  const html = `<nav>Poslovi Firme</nav><h1>Backend developer</h1>
    <div class="__job-content"><p>${AD_BODY}</p></div><footer>Uslovi</footer>`;

  const { job } = await extract(t, html, "https://helloworld.rs/posao/x/1");

  assert.equal(job.strategy, "selectors");
  assert.equal(job.text, lines("Backend developer", AD_BODY));
});

const parse = (html) => {
  const { window } = new JSDOM(html);
  Object.defineProperty(window.HTMLElement.prototype, "innerText", {
    get() {
      return innerText(this);
    },
  });
  return window.document;
};

test("an adapter turns a saved page into a structured listing", () => {
  const url = "https://dzobs.com/posao/backend-programer";

  assert.deepEqual(adapterFor(url).extract(parse(fixture("dzobs.html")), { url }), {
    title: "Backend programer",
    company: null,
    location: null,
    seniority: null,
    description: DZOBS_AD,
    postedAt: null,
    url,
  });
});

test("an unknown site gets the generic adapter, which reads JobPosting microdata", () => {
  const url = "https://jobs.example.com/1";
  const adapter = adapterFor(url);
  assert.equal(adapter.id, "generic");

  const listing = adapter.extract(
    parse(`<nav>Home</nav><div itemscope itemtype="https://schema.org/JobPosting">
      <h1 itemprop="title">Developer</h1>
      <div itemprop="hiringOrganization"><span itemprop="name">Example Widgets</span></div>
      <span itemprop="addressLocality">Sarajevo</span>
      <time itemprop="datePosted" datetime="2026-01-02">2 January</time>
      <div itemprop="description"><p>${AD_BODY}</p></div></div>`),
    { url },
  );

  assert.deepEqual(listing, {
    title: "Developer",
    company: "Example Widgets",
    location: "Sarajevo",
    seniority: null,
    description: lines("Developer", "Example Widgets", "Sarajevo", AD_BODY),
    postedAt: "2026-01-02",
    url,
  });
});

test("the generic adapter uses main content, and never the whole page", () => {
  const url = "https://example.com/careers";
  const read = (html) => adapterFor(url).extract(parse(html), { url }).description;

  assert.equal(read(`<nav>Home</nav><main><p>${AD_BODY}</p></main>`), AD_BODY);
  assert.equal(read(`<div><p>${AD_BODY}</p></div>`), "");
});

const pdfFile = (name) => {
  const bytes = fixture(name);
  return {
    name,
    type: "application/pdf",
    size: bytes.length,
    arrayBuffer: async () => new Uint8Array(bytes).buffer,
  };
};

test("the text of every page of a PDF is extracted", async () => {
  assert.equal(
    await extractPdfText(pdfFile("cv.pdf")),
    "Test Candidate - synthetic CV Skills: Python, FastAPI, PostgreSQL" +
      "\n\nExperience: backend developer at Example Widgets",
  );
});

test("an image-only PDF gives no text and is reported as scanned", async () => {
  assert.equal(await extractPdfText(pdfFile("scanned.pdf")), "");
  await assert.rejects(readCv(pdfFile("scanned.pdf"), extractPdfText), {
    name: "CvError",
    message: /scanned/,
  });
});
