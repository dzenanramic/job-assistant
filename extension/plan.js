// The free allowance and the paid pass, for a server that charges (PAY-001). Both values
// are kept on disk: a pass has to survive a browser restart, and so has the count.
// Never log either.
export const LICENSE_KEY = "licenseKey";
// A random number that says which free analyses belong together.
const INSTALL_KEY = "installId";

export const getLicense = async () =>
  (await chrome.storage.local.get(LICENSE_KEY))[LICENSE_KEY] ?? "";

export const saveLicense = (key) =>
  key
    ? chrome.storage.local.set({ [LICENSE_KEY]: key })
    : chrome.storage.local.remove(LICENSE_KEY);

const getInstallId = async () =>
  (await chrome.storage.local.get(INSTALL_KEY))[INSTALL_KEY];

// Made only once a server says it counts, so a server of your own never gets one.
// Returns whether it is new.
export const ensureInstallId = async () => {
  if (await getInstallId()) return false;
  await chrome.storage.local.set({ [INSTALL_KEY]: crypto.randomUUID() });
  return true;
};

// `license` stands in for the saved key, to try one before it is saved.
export const planHeaders = async (license) => {
  const key = license ?? (await getLicense());
  const installId = await getInstallId();
  return {
    ...(key && { "X-License-Key": key }),
    ...(installId && { "X-Install-Id": installId }),
  };
};
