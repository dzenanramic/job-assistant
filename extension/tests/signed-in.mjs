// chrome.storage.session holding a current token for the default server, so that a
// test of one request sees only that request.
export const signedIn = {
  get: async () => ({
    session: { url: "http://127.0.0.1:8000", token: "test-token", renewAt: Infinity },
  }),
};

// chrome.storage.local with nothing in it: no pass and no install id.
export const emptyLocal = { get: async () => ({}) };
