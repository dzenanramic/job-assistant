/** @typedef {import("../types/api").components["schemas"]} Schemas */
/** @typedef {Schemas["AnalyzeRequest"]} AnalyzeRequest */
/** @typedef {Schemas["AnalyzeResult"]} AnalysisResponse */
/** @typedef {Schemas["CvResponse"]} CvResponse */
/** @typedef {Schemas["JobUrlResponse"]} JobUrlResponse */
/** @typedef {Schemas["PlanResponse"]} PlanResponse */

// Analysis chains several model calls, so this is deliberately generous.
const TIMEOUT_MS = 120_000;

export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {string} [code] the server's error code, when it sent one
   * @param {number} [status] the HTTP status, when there was a reply
   */
  constructor(message, code, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** @param {string} raw */
const parseJson = (raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

/**
 * @param {Response} response
 * @param {Schemas["ErrorResponse"] | undefined} body
 */
const httpError = (response, body) => {
  const { code, message } = body?.error ?? {};
  let text = message || `The server answered with error ${response.status}.`;
  const wait = response.headers.get("Retry-After");
  if (wait && /^\d+$/.test(wait)) {
    const seconds = Number(wait);
    text +=
      seconds < 120
        ? ` Try again in ${seconds} seconds.`
        : ` Try again in ${Math.ceil(seconds / 60)} minutes.`;
  }
  return new ApiError(text, code, response.status);
};

/**
 * @param {string} baseUrl
 * @param {typeof fetch} [fetchFn]
 */
export const createApi = (baseUrl, fetchFn = (...args) => fetch(...args)) => {
  // The anonymous access token, held only in this variable. Never log it.
  /** @type {{ token: string, renewAt: number } | null} */
  let session = null;
  // The key of a paid pass, held only in this variable. Never log it.
  let passKey = "";

  /**
   * @param {string} path
   * @param {RequestInit} options
   */
  const send = async (path, options) => {
    let response;
    let raw;
    try {
      response = await fetchFn(`${baseUrl}${path}`, {
        ...options,
        // a redirect could pass the CV on to another server
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      raw = await response.text();
    } catch (error) {
      throw new ApiError(
        error instanceof Error && error.name === "TimeoutError"
          ? "The server took too long to answer. Please try again."
          : `Could not reach the server at ${baseUrl}. Check that it is running and allows this page.`,
      );
    }
    return { response, body: raw ? parseJson(raw) : undefined };
  };

  /** @param {string} token */
  const bearer = (token) => ({ Authorization: `Bearer ${token}` });
  /** @returns {Record<string, string>} */
  const pass = () => (passKey ? { "X-License-Key": passKey } : {});

  // The current token, or a new one: there is no sign-in. It is renewed half way
  // through its life, which keeps the session and so an uploaded CV.
  const sessionToken = async () => {
    if (session && Date.now() < session.renewAt) return session.token;
    const { response, body } = await send("/api/v1/session", {
      method: "POST",
      headers: session ? bearer(session.token) : {},
    });
    if (!response.ok) throw httpError(response, body);
    if (typeof body?.token !== "string" || !(body.expires_in_seconds > 0)) {
      throw new ApiError("The server sent a reply this page cannot read.");
    }
    session = { token: body.token, renewAt: Date.now() + body.expires_in_seconds * 500 };
    return session.token;
  };

  /**
   * @param {string} path
   * @param {RequestInit} options
   */
  const request = async (path, options) => {
    const attempt = async () => {
      const token = await sessionToken();
      return send(path, { ...options, headers: { ...options.headers, ...pass(), ...bearer(token) } });
    };
    let { response, body } = await attempt();
    // Expired, revoked or the server restarted. Nothing was done, so once more.
    if (response.status === 401) {
      session = null;
      ({ response, body } = await attempt());
    }
    if (!response.ok) throw httpError(response, body);
    return body;
  };

  return {
    /**
     * What can still be used; null from a server too old to have plans.
     * @returns {Promise<PlanResponse | null>}
     */
    async plan() {
      try {
        const body = await request("/api/v1/plan", { method: "GET" });
        if (!["unlimited", "free", "pro"].includes(body?.plan) || !body.allowances) {
          throw new ApiError("The server sent a reply this page cannot read.");
        }
        return body;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },

    /** @param {string} key empty for the free plan */
    usePass(key) {
      passKey = key;
    },

    /**
     * @param {AnalyzeRequest} payload
     * @returns {Promise<AnalysisResponse>}
     */
    async analyze(payload) {
      const body = await request("/api/v1/jobs/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const lists = ["strengths", "gaps", "suggestions"];
      if (typeof body?.score !== "number" || !lists.every((key) => Array.isArray(body[key]))) {
        throw new ApiError("The server sent a reply this page cannot read.");
      }
      return body;
    },

    /**
     * @param {string} url
     * @returns {Promise<JobUrlResponse>}
     */
    async fetchJob(url) {
      const body = await request("/api/v1/analyze-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      if (typeof body?.text !== "string") {
        throw new ApiError("The server sent a reply this page cannot read.");
      }
      return body;
    },

    /**
     * @param {File} file
     * @returns {Promise<CvResponse>}
     */
    async uploadCv(file) {
      const form = new FormData();
      form.append("file", file);
      const body = await request("/api/v1/cv", { method: "POST", body: form });
      if (typeof body?.cv_id !== "string" || typeof body.text !== "string") {
        throw new ApiError("The server sent a reply this page cannot read.");
      }
      return body;
    },

    /** @param {string} cvId */
    async deleteCv(cvId) {
      await request(`/api/v1/cv/${encodeURIComponent(cvId)}`, { method: "DELETE" });
    },
  };
};
