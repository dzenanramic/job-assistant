import { adapterById, boardFor, boards, readPage } from "./adapters.js";
import { t } from "./i18n.js";
import { ExtractError } from "./text-utils.js";

export const UNSUPPORTED_PAGE = t("unsupportedPage");

// Returns { id, name } for a supported job page, otherwise undefined.
export const detectSite = (url) => {
  let adapter;
  try {
    adapter = boardFor(url);
  } catch {
    return undefined;
  }
  return adapter && { id: adapter.id, name: adapter.name };
};

// Query parameters that do not change which ad is shown.
const TRACKING_PARAMS = /^(utm_.*|mc_.*|fbclid|gclid|msclkid|trk|trackingId|refId)$/i;

// Drops the unread count and the site name that sites add to the tab title.
const SITE_SUFFIX = new RegExp(
  `\\s*[|–-]\\s*(${boards.map((board) => board.titleSuffix).join("|")})\\s*$`,
  "i",
);
const cleanTitle = (title = "") =>
  title
    .replace(/^\(\d+\+?\)\s*/, "")
    .replace(SITE_SUFFIX, "")
    .trim();

// Identifies the job a tab is showing: { key, site, url, title, jobId, tabId }, or
// undefined for a page that is not a supported job page.
export const jobFromTab = (tab) => {
  const site = detectSite(tab?.url);
  if (!site) return undefined;

  const url = new URL(tab.url);
  const adapter = adapterById(site.id);
  const jobId = adapter.jobId(url);

  for (const name of [...url.searchParams.keys()]) {
    if (TRACKING_PARAMS.test(name)) url.searchParams.delete(name);
  }
  url.searchParams.sort();
  const address = `${url.pathname.replace(/\/+$/, "")}${url.search}`;

  // A LinkedIn search page's title names the search, not the selected ad.
  const titleNamesJob = !jobId || url.pathname.startsWith("/jobs/view/");

  return {
    key: `${site.id}:${jobId ?? address}`,
    site,
    // The address without tracking, for opening the ad again later.
    url: jobId
      ? adapter.jobUrl(jobId)
      : `${url.origin}${url.pathname}${url.search}`,
    jobId,
    title:
      (titleNamesJob && cleanTitle(tab.title)) ||
      (jobId
        ? t("fallbackJobTitle", site.name, jobId)
        : t("fallbackPageTitle", site.name)),
    tabId: tab.id,
  };
};

export const activeTab = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
};

export const extractText = async (tab) => {
  tab ??= await activeTab();

  // tab.url is undefined on pages outside host_permissions.
  const job = jobFromTab(tab);
  if (!job) throw new ExtractError(UNSUPPORTED_PAGE);

  const adapter = adapterById(job.site.id);
  console.log(`Job text extraction: adapter=${adapter.id}`);
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: readPage,
    args: [adapter.selector, job.jobId ?? null],
  });

  // Text read while the tab moved to another ad could belong to either one.
  if (jobFromTab(await chrome.tabs.get(tab.id))?.key !== job.key) {
    throw new ExtractError(t("pageChanged"));
  }

  return { ...result, site: job.site, url: job.url };
};
