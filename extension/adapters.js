// The registry of job sites. Everything the code needs to know about a site is in
// its entry here; only manifest.json's host_permissions has to repeat its hosts
// (a test compares the two).
//
// An adapter is { id, name, matches(url), extract(document, { url }) }, and
// extract returns a JobListing:
// { title, company, location, seniority, description, postedAt, url }
// A field the page does not mark up is null. `description` is "" when the ad was
// not found.

export const MIN_JOB_CHARS = 200;

// Runs inside the page, so it can't use anything from this module.
export const readPage = (selector, jobId, doc = document) => {
  const textOf = (element) => element?.innerText?.trim() ?? "";
  const longest = (query) =>
    [...doc.querySelectorAll(query)]
      .map(textOf)
      .sort((a, b) => b.length - a.length)[0];

  // schema.org microdata, trusted only when the page marks up exactly one job.
  const postings = doc.querySelectorAll('[itemtype*="schema.org/JobPosting"]');
  const posting = postings.length === 1 ? postings[0] : null;
  const prop = (name) => posting?.querySelector(`[itemprop~="${name}"]`);
  const named = (name) => {
    const element = prop(name);
    return element?.querySelector('[itemprop~="name"]') ?? element;
  };

  let containers = [prop("description")].filter(Boolean);
  if (!containers.length && selector) {
    const found = [...doc.querySelectorAll(selector)];
    containers = found.filter(
      (element) =>
        element.checkVisibility?.() !== false &&
        !found.some((other) => other !== element && other.contains(element)),
    );
  }

  // A link to the ad itself carries its title, also on search pages.
  const jobLink =
    jobId &&
    [...doc.querySelectorAll('a[href*="/jobs/view/"]')].find(
      (link) =>
        new RegExp(`/jobs/view/(?:[^/?]*-)?${jobId}(?![0-9])`).test(link.href) &&
        link.innerText.trim(),
    );
  const jobTitle = textOf(jobLink).split("\n")[0];
  const posted = prop("datePosted");

  return {
    text: doc.body.innerText,
    mainText: longest("main, [role=main]") || longest("article") || "",
    containerText: containers.map(textOf).join("\n\n").trim(),
    jobTitle,
    // With a job id the page lists several jobs, so its heading may not be the ad's.
    title: textOf(prop("title")) || jobTitle || (jobId ? "" : textOf(doc.querySelector("h1"))),
    company: textOf(named("hiringOrganization")),
    location: textOf(prop("addressLocality")),
    seniority: textOf(prop("experienceRequirements")),
    postedAt:
      posted?.getAttribute("datetime") ||
      posted?.getAttribute("content") ||
      textOf(posted),
  };
};

// Cuts the text at whichever markers are present. An empty marker means the site
// has none on that side; `missed` is true when an expected one was not found.
const trimByMarkers = (text, { start, end }) => {
  const lowerText = text.toLowerCase();

  const startIndex = start ? lowerText.indexOf(start) : -1;
  const from = startIndex === -1 ? 0 : startIndex + start.length;

  const endIndex = end ? lowerText.indexOf(end, from) : -1;
  const to = endIndex === -1 ? text.length : endIndex;

  return {
    text: text.slice(from, to).trim(),
    found: startIndex !== -1 || endIndex !== -1,
    missed: (!!start && startIndex === -1) || (!!end && endIndex === -1),
  };
};

// Finds the ad in what readPage returned. Strategies: "selectors" (the ad's own
// element), "markers", "main-content", "partial-markers" and, with no usable text
// to offer, "no-match". The whole page is never used when nothing narrows it down.
const findAd = (markers, { text, mainText = "", containerText = "" }) => {
  const main = mainText.trim();
  const container = containerText.trim();
  const fromContainer = () => {
    if (container.length < MIN_JOB_CHARS) return undefined;
    const trimmed = markers ? trimByMarkers(container, markers).text : container;
    return trimmed.length >= MIN_JOB_CHARS
      ? { text: trimmed, strategy: "selectors" }
      : undefined;
  };

  if (!markers) {
    return (
      fromContainer() ??
      (main
        ? { text: main, strategy: "main-content" }
        : { text: "", strategy: "no-match" })
    );
  }

  // A start marker already leaves out the ad's header, so the ad's own element
  // loses nothing. Without one the header is worth keeping, so markers go first.
  if (markers.start) {
    const found = fromContainer();
    if (found) return found;
  }
  // A marker on one side only leaves the other side open. The main content closes
  // it, which keeps the site's navigation and footer out.
  if (!markers.start || !markers.end) {
    const inMain = trimByMarkers(main, markers);
    if (!inMain.missed && inMain.text.length >= MIN_JOB_CHARS) {
      return { text: inMain.text, strategy: "markers" };
    }
  }
  const byContainer = fromContainer();
  if (byContainer) return byContainer;

  const whole = trimByMarkers(text, markers);
  if (!whole.missed) return { text: whole.text, strategy: "markers" };
  if (main && main !== text.trim()) {
    return { text: trimByMarkers(main, markers).text, strategy: "main-content" };
  }
  if (whole.found) return { text: whole.text, strategy: "partial-markers" };
  return { text: "", strategy: "no-match" };
};

// The ad's own element usually leaves out the title, company and location.
const withHeader = (description, page) => {
  const lower = description.toLowerCase();
  const header = [page.title, page.company, page.location].filter(
    (value) => value && !lower.includes(value.toLowerCase()),
  );
  return [...header, description].join("\n");
};

const createAdapter = ({ markers, selector = null, jobId = () => undefined, ...site }) => {
  // { listing, strategy } from what readPage returned.
  const toListing = (page, url = null) => {
    const { text, strategy } = findAd(markers, page);
    return {
      strategy,
      listing: {
        title: page.title || null,
        company: page.company || null,
        location: page.location || null,
        seniority: page.seniority || null,
        description: strategy === "selectors" ? withHeader(text, page) : text,
        postedAt: page.postedAt || null,
        url,
      },
    };
  };
  return {
    ...site,
    selector,
    jobId,
    toListing,
    extract: (document, { url }) =>
      toListing(readPage(selector, jobId(new URL(url)) ?? null, document), url)
        .listing,
  };
};

const board = ({ hosts, path, ...site }) =>
  createAdapter({
    ...site,
    hosts,
    path,
    matches: (url) => {
      const { protocol, hostname, pathname } = new URL(url);
      return protocol === "https:" && hosts.includes(hostname) && pathname.startsWith(path);
    },
  });

export const boards = [
  board({
    id: "linkedin",
    name: "LinkedIn",
    hosts: ["www.linkedin.com"],
    path: "/jobs/",
    titleSuffix: "LinkedIn",
    markers: { start: "about the job", end: "" },
    // Not checked against the live site. The markers apply if it matches nothing.
    selector: "#job-details, .jobs-description__content",
    // LinkedIn shows one ad under many addresses, and its search pages change ads
    // by changing only currentJobId.
    jobId: ({ pathname, searchParams }) =>
      pathname.match(/^\/jobs\/view\/(?:[^/]*-)?(\d+)\/?$/)?.[1] ??
      searchParams.get("currentJobId")?.match(/^\d+$/)?.[0],
    jobUrl: (id) => `https://www.linkedin.com/jobs/view/${id}/`,
  }),
  board({
    id: "dzobs",
    name: "Dzobs",
    hosts: ["dzobs.com", "www.dzobs.com"],
    path: "/posao/",
    titleSuffix: "Dzobs(\\.com)?",
    markers: { start: "objavi oglas", end: "prijavi se" },
  }),
  board({
    id: "helloworld",
    name: "HelloWorld",
    hosts: ["helloworld.rs", "www.helloworld.rs"],
    path: "/posao/",
    titleSuffix: "HelloWorld(\\.rs)?",
    markers: { start: "", end: "pogledaj profil kompanije" },
    // As in the backend's services/job_page.py.
    selector: ".__job-content",
  }),
];

// Best effort for any other https page: the page's JobPosting microdata, or else
// its main/article content, which may hold much more or less than the ad. The
// extension does not use it on a tab: it has no permission to read other sites.
export const genericAdapter = createAdapter({
  id: "generic",
  name: "Generic",
  markers: null,
  matches: (url) => new URL(url).protocol === "https:",
});

export const boardFor = (url) => boards.find((adapter) => adapter.matches(url));
export const adapterFor = (url) =>
  boardFor(url) ?? (genericAdapter.matches(url) ? genericAdapter : undefined);
export const adapterById = (id) =>
  [...boards, genericAdapter].find((adapter) => adapter.id === id);
