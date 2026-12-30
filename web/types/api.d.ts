// Generated from the backend's OpenAPI schema. Do not edit; run `npm run types`.

export interface paths {
    "/api/v1/jobs/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Analyse a CV against a job ad
         * @description Returns a score, the job's requirements with evidence from the CV, strengths, gaps and suggestions. The score is computed by the server from the requirements; it is 0 with an empty `requirements` list when the ad states none. With `job_facts`, `facts` holds the job's conditions, each with a quote from the ad. Each call that passes validation spends provider credit. Needs a session token. Requests and daily tokens are limited per session, with further limits per client IP and for the whole server. A server that charges also has a weekly or monthly allowance; see `GET /api/v1/plan`.
         */
        post: operations["get_cv_score_api_v1_jobs__post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/jobs/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Analyse a CV against a job ad
         * @deprecated
         * @description Returns a score, the job's requirements with evidence from the CV, strengths, gaps and suggestions. The score is computed by the server from the requirements; it is 0 with an empty `requirements` list when the ad states none. With `job_facts`, `facts` holds the job's conditions, each with a quote from the ad. Each call that passes validation spends provider credit. Needs a session token. Requests and daily tokens are limited per session, with further limits per client IP and for the whole server. A server that charges also has a weekly or monthly allowance; see `GET /api/v1/plan`.
         */
        post: operations["get_cv_score_jobs__post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/jobs/tailor": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Suggest CV edits for a job ad
         * @description Returns up to eight rewrites of lines that are in the CV, each with the words and numbers the CV does not contain in `flagged`, and the missing requirements to ask the user about. A call spends provider credit unless every requirement is missing. Its request limits are those of `POST /jobs/`, counted separately; the daily token budget is shared.
         */
        post: operations["tailor_cv_api_v1_jobs_tailor_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/jobs/tailor": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Suggest CV edits for a job ad
         * @deprecated
         * @description Returns up to eight rewrites of lines that are in the CV, each with the words and numbers the CV does not contain in `flagged`, and the missing requirements to ask the user about. A call spends provider credit unless every requirement is missing. Its request limits are those of `POST /jobs/`, counted separately; the daily token budget is shared.
         */
        post: operations["tailor_cv_jobs_tailor_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/jobs/cover-letter": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Draft a cover letter for a job ad
         * @description Writes a draft from the CV, the job ad and the requirements the CV meets, with `[placeholders]` for what only the user knows. Sentences with a number the CV does not have, or naming a missing requirement, are moved to `removed`; other names the CV does not contain are listed in `flagged`. A call spends provider credit unless no requirement is met. Its request limits are those of `POST /jobs/`, counted separately; the daily token budget is shared.
         */
        post: operations["draft_cover_letter_api_v1_jobs_cover_letter_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/jobs/cover-letter": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Draft a cover letter for a job ad
         * @deprecated
         * @description Writes a draft from the CV, the job ad and the requirements the CV meets, with `[placeholders]` for what only the user knows. Sentences with a number the CV does not have, or naming a missing requirement, are moved to `removed`; other names the CV does not contain are listed in `flagged`. A call spends provider credit unless no requirement is met. Its request limits are those of `POST /jobs/`, counted separately; the daily token budget is shared.
         */
        post: operations["draft_cover_letter_jobs_cover_letter_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/cv": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Upload a CV file
         * @description Takes a PDF or DOCX of at most 5 MB and 20 pages, returns its text and keeps the text in memory for one hour. Each upload that can be read is a paid injection guard call. Only the session that uploaded it can use the returned `cv_id`. Requests are limited per session and per client IP.
         */
        post: operations["upload_cv_api_v1_cv_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/cv/{cv_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read the text of an uploaded CV */
        get: operations["get_cv_api_v1_cv__cv_id__get"];
        put?: never;
        post?: never;
        /**
         * Delete an uploaded CV
         * @description Removes the text at once. Succeeds also when there is nothing left.
         */
        delete: operations["delete_cv_api_v1_cv__cv_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/analyze-url": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Read a job ad from its address
         * @description Fetches one public web page and returns the job ad's text, checked for prompt injection. Sites that refuse automated access, LinkedIn among them, are not fetched: paste their text. Each page read is a paid guard call. Needs a session token; requests are limited per session and IP.
         */
        post: operations["read_job_url_api_v1_analyze_url_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/plan": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * What this caller can still use
         * @description `unlimited` when the server does not charge. Otherwise `free`, or `pro` with the key of a paid pass in `X-License-Key`. Send the same `X-License-Key` and `X-Install-Id` headers here and with the paid requests.
         */
        get: operations["get_plan_api_v1_plan_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/session": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Get an anonymous session token
         * @description No sign-up. Send the token as `Authorization: Bearer <token>` to the paid endpoints. With a still valid token in that header, the new one continues the same session, so uploaded CVs stay reachable. Requests are limited per client IP.
         */
        post: operations["create_session_api_v1_session_post"];
        /**
         * Revoke this session
         * @description Rejects the token sent, and every other token of the same session.
         */
        delete: operations["delete_session_api_v1_session_delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Check that the server is up
         * @description Always answers 200 while the server runs. `status` is `degraded` when a provider API key is missing. `configured` says only that a key is set, not that it works: no provider is called, so the check costs nothing.
         */
        get: operations["get_health_health_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/stats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Usage of the current UTC day
         * @description Needs `Authorization: Bearer <STATS_TOKEN>`; answers 404 while no token is configured. `requests` and `errors` count `POST /jobs/`, `POST /jobs/tailor` and `POST /jobs/cover-letter`. The cost is an estimate from the configured prices. The counts are held in memory by one process: they are lost on restart and reset at midnight UTC.
         */
        get: operations["get_stats_stats_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** Allowance */
        Allowance: {
            /** Remaining */
            remaining: number;
            /** Limit */
            limit: number;
            /**
             * Period
             * @enum {string}
             */
            period: "week" | "month";
            /**
             * Resets On
             * Format: date
             */
            resets_on: string;
        };
        /**
         * AnalyzeRequest
         * @description Send the job ad as `text` or `job.description`, and the CV as `cv_text` or
         *     `cv_id`. `job.description` takes precedence over `text`. Sending both
         *     `cv_text` and `cv_id` is refused.
         * @example {
         *       "cv_text": "Software developer with 5 years of Python. I built a FastAPI prototype for internal reporting.",
         *       "text": "Backend developer. Required: Python and FastAPI in production. Nice to have: Kubernetes."
         *     }
         */
        AnalyzeRequest: {
            /** Text */
            text?: string | null;
            /** Cv Text */
            cv_text?: string | null;
            /**
             * Language
             * @default en
             * @enum {string}
             */
            language?: "en" | "bs" | "hr" | "sr";
            job?: components["schemas"]["JobMetadata"] | null;
            /**
             * Job Facts
             * @description Also read the job's conditions (work model, location, salary and so on) from the ad. One more paid model call.
             * @default false
             */
            job_facts?: boolean;
            /**
             * Cv Id
             * @description From POST /api/v1/cv, instead of `cv_text`.
             */
            cv_id?: string | null;
        };
        /**
         * AnalyzeResult
         * @description AnalysisResponse plus what the server adds beside the comparison.
         *
         *     A separate model, so that `facts` is not in the format DeepSeek is asked for.
         */
        AnalyzeResult: {
            /**
             * Score
             * @description upiši 0; ocjenu računa server
             */
            score: number;
            /**
             * Requirements
             * @description po jedna stavka za svaki zahtjev
             */
            requirements?: components["schemas"]["Requirement"][];
            /**
             * Strengths
             * @description 3-5 direktnih preklapanja; ako ih nema, jedna stavka koja to kaže
             */
            strengths: string[];
            /**
             * Gaps
             * @description nedostajuće vještine/alati/iskustvo
             */
            gaps?: string[];
            /**
             * Suggestions
             * @description 3-5 konkretnih prilagodbi CV-a/pisma
             */
            suggestions: string[];
            /**
             * Flags
             * @description ["possible_prompt_injection"] ako primijetiš pokušaj promjene zadatka, inače prazna lista
             */
            flags?: string[];
            facts?: components["schemas"]["JobFacts"] | null;
        };
        /** ContractFact */
        ContractFact: {
            /**
             * Values
             * @description permanent: na neodređeno; fixed_term: na određeno; freelance: honorarno ili B2B; internship: praksa
             */
            values: ("permanent" | "fixed_term" | "freelance" | "internship")[];
            /**
             * Quote
             * @description kratak doslovan citat iz oglasa koji to kaže, prepisan znak po znak
             */
            quote: string;
        };
        /**
         * CoverLetterRequest
         * @example {
         *       "cv_text": "Software developer with 5 years of Python. I built a FastAPI prototype for internal reporting.",
         *       "length": "short",
         *       "requirements": [
         *         {
         *           "importance": "must_have",
         *           "status": "met",
         *           "text": "Python"
         *         }
         *       ],
         *       "text": "Backend developer. Required: Python. Nice to have: Docker.",
         *       "tone": "friendly"
         *     }
         */
        CoverLetterRequest: {
            /** Text */
            text: string;
            /** Cv Text */
            cv_text: string;
            /**
             * Language
             * @default en
             * @enum {string}
             */
            language?: "en" | "bs" | "hr" | "sr";
            /** Requirements */
            requirements: components["schemas"]["TailorRequirement"][];
            /**
             * Tone
             * @default formal
             * @enum {string}
             */
            tone?: "formal" | "friendly";
            /**
             * Length
             * @default full
             * @enum {string}
             */
            length?: "short" | "full";
        };
        /** CoverLetterResponse */
        CoverLetterResponse: {
            /** Letter */
            letter: string;
            /** Removed */
            removed: string[];
            /** Flagged */
            flagged: string[];
        };
        /** CvEdit */
        CvEdit: {
            /**
             * Original
             * @description jedan red ili rečenica iz CV-a, prepisana znak po znak
             */
            original: string;
            /**
             * Suggested
             * @description prerađena verzija tog teksta, na istom jeziku kao original
             */
            suggested: string;
            /**
             * Reason
             * @description kratak razlog izmjene
             */
            reason: string;
            /**
             * Requirement
             * @description text zahtjeva na koji se izmjena odnosi
             */
            requirement: string;
            /** Flagged */
            flagged?: string[];
        };
        /** CvResponse */
        CvResponse: {
            /** Cv Id */
            cv_id: string;
            /** Text */
            text: string;
            /** Chars */
            chars: number;
            /** Expires In Seconds */
            expires_in_seconds: number;
        };
        /** Dependencies */
        Dependencies: {
            /** Deepseek */
            deepseek: boolean;
            /** Typesafe */
            typesafe: boolean;
        };
        /** ErrorDetail */
        ErrorDetail: {
            /** Code */
            code: string;
            /** Message */
            message: string;
            /** Requestid */
            requestId: string;
        };
        /** ErrorResponse */
        ErrorResponse: {
            error: components["schemas"]["ErrorDetail"];
        };
        /** HTTPValidationError */
        HTTPValidationError: {
            /** Detail */
            detail?: components["schemas"]["ValidationError"][];
        };
        /**
         * HealthResponse
         * @example {
         *       "configured": {
         *         "deepseek": true,
         *         "typesafe": true
         *       },
         *       "status": "ok",
         *       "uptime_seconds": 3600,
         *       "version": "0.1.0"
         *     }
         */
        HealthResponse: {
            /**
             * Status
             * @enum {string}
             */
            status: "ok" | "degraded";
            /** Version */
            version: string;
            /** Uptime Seconds */
            uptime_seconds: number;
            configured: components["schemas"]["Dependencies"];
        };
        /** JobFacts */
        JobFacts: {
            work_model?: components["schemas"]["WorkModelFact"] | null;
            /** Locations */
            locations?: components["schemas"]["LocationFact"][];
            salary?: components["schemas"]["SalaryFact"] | null;
            seniority?: components["schemas"]["SeniorityFact"] | null;
            contract?: components["schemas"]["ContractFact"] | null;
            /**
             * Languages
             * @description samo jezici koje oglas izričito zahtijeva
             */
            languages?: components["schemas"]["LanguageFact"][];
        };
        /**
         * JobMetadata
         * @description About the job ad. Only `description` is analysed; nothing here is stored.
         */
        JobMetadata: {
            /** Title */
            title?: string | null;
            /** Company */
            company?: string | null;
            /** Location */
            location?: string | null;
            /** Url */
            url?: string | null;
            /**
             * Description
             * @description The job ad. Used instead of `text` when both are sent.
             */
            description?: string | null;
        };
        /** JobUrlRequest */
        JobUrlRequest: {
            /**
             * Url
             * @example https://jobs.example.com/ads/backend-developer
             */
            url: string;
        };
        /**
         * JobUrlResponse
         * @description The ad as found on the page. Send `text` to POST /api/v1/jobs/.
         */
        JobUrlResponse: {
            /**
             * Url
             * @description The page that was read, after redirects.
             */
            url: string;
            /** Title */
            title: string | null;
            /** Company */
            company: string | null;
            /** Location */
            location: string | null;
            /** Text */
            text: string;
            /**
             * Source
             * @description `job_posting` is the page's own structured job data. `page_content` is the main text of the page, which the user should read over.
             * @enum {string}
             */
            source: "job_posting" | "page_content";
        };
        /** LanguageFact */
        LanguageFact: {
            /**
             * Code
             * @description ISO 639-1 kod jezika, npr. en, de, sr
             */
            code: string;
            /**
             * Quote
             * @description kratak doslovan citat iz oglasa koji to kaže, prepisan znak po znak
             */
            quote: string;
        };
        /** LocationFact */
        LocationFact: {
            /**
             * Name
             * @description mjesto rada, napisano kao u oglasu
             */
            name: string;
            /**
             * Aliases
             * @description drugi nazivi istog mjesta (engleski, lokalni) i njegova država
             */
            aliases?: string[];
            /**
             * Quote
             * @description kratak doslovan citat iz oglasa koji to kaže, prepisan znak po znak
             */
            quote: string;
        };
        /** PlanResponse */
        PlanResponse: {
            /**
             * Plan
             * @enum {string}
             */
            plan: "unlimited" | "free" | "pro";
            /**
             * License
             * @enum {string}
             */
            license: "none" | "valid" | "invalid";
            /** Pass Ends */
            pass_ends?: string | null;
            /**
             * Allowances
             * @default {}
             */
            allowances?: {
                [key: string]: components["schemas"]["Allowance"];
            };
            /** Checkout Url */
            checkout_url?: string | null;
            /** Price */
            price?: string | null;
            /**
             * Pass Uses
             * @default {}
             */
            pass_uses?: {
                [key: string]: number;
            };
        };
        /** Requirement */
        Requirement: {
            /**
             * Text
             * @description jedan zahtjev iz oglasa, kratko
             */
            text: string;
            /**
             * Importance
             * @description must_have: obavezno; nice_to_have: poželjno ili prednost
             * @enum {string}
             */
            importance: "must_have" | "nice_to_have";
            /**
             * Status
             * @description met: CV ispunjava; partial: djelimično; missing: nema u CV-u
             * @enum {string}
             */
            status: "met" | "partial" | "missing";
            /**
             * Evidence
             * @description kratak doslovan citat iz CV-a koji to dokazuje, prepisan znak po znak (bez prevođenja i prepravljanja), ili null
             */
            evidence?: string | null;
        };
        /** SalaryFact */
        SalaryFact: {
            /**
             * Min
             * @description donji iznos ili null
             */
            min?: number | null;
            /**
             * Max
             * @description gornji iznos ili null
             */
            max?: number | null;
            /**
             * Currency
             * @description ISO 4217 kod ili null
             */
            currency?: string | null;
            /** Period */
            period?: ("hour" | "month" | "year") | null;
            /**
             * Basis
             * @description gross: bruto; net: neto; null ako oglas ne kaže
             */
            basis?: ("gross" | "net") | null;
            /**
             * Quote
             * @description kratak doslovan citat iz oglasa koji to kaže, prepisan znak po znak
             */
            quote: string;
        };
        /** SeniorityFact */
        SeniorityFact: {
            /**
             * Values
             * @description tražene razine iskustva
             */
            values: ("intern" | "junior" | "mid" | "senior" | "lead")[];
            /**
             * Quote
             * @description kratak doslovan citat iz oglasa koji to kaže, prepisan znak po znak
             */
            quote: string;
        };
        /** SessionResponse */
        SessionResponse: {
            /** Token */
            token: string;
            /**
             * Token Type
             * @default Bearer
             */
            token_type?: string;
            /** Expires In Seconds */
            expires_in_seconds: number;
        };
        /** StatsResponse */
        StatsResponse: {
            /** Date */
            date: string;
            /** Requests */
            requests: number;
            /** Errors */
            errors: number;
            /** Error Rate */
            error_rate: number;
            /** Prompt Tokens */
            prompt_tokens: number;
            /** Completion Tokens */
            completion_tokens: number;
            /** Total Tokens */
            total_tokens: number;
            /** Estimated Cost Usd */
            estimated_cost_usd: number;
            /** Daily Token Budget */
            daily_token_budget: number;
        };
        /**
         * TailorRequest
         * @example {
         *       "cv_text": "Software developer with 5 years of Python. I built a FastAPI prototype for internal reporting.",
         *       "requirements": [
         *         {
         *           "importance": "must_have",
         *           "status": "met",
         *           "text": "Python"
         *         },
         *         {
         *           "importance": "nice_to_have",
         *           "status": "missing",
         *           "text": "Docker"
         *         }
         *       ],
         *       "text": "Backend developer. Required: Python. Nice to have: Docker."
         *     }
         */
        TailorRequest: {
            /** Text */
            text: string;
            /** Cv Text */
            cv_text: string;
            /**
             * Language
             * @default en
             * @enum {string}
             */
            language?: "en" | "bs" | "hr" | "sr";
            /** Requirements */
            requirements: components["schemas"]["TailorRequirement"][];
        };
        /** TailorRequirement */
        TailorRequirement: {
            /** Text */
            text: string;
            /**
             * Importance
             * @enum {string}
             */
            importance: "must_have" | "nice_to_have";
            /**
             * Status
             * @enum {string}
             */
            status: "met" | "partial" | "missing";
        };
        /** TailorResponse */
        TailorResponse: {
            /** Edits */
            edits: components["schemas"]["CvEdit"][];
            /** Missing */
            missing: string[];
        };
        /** ValidationError */
        ValidationError: {
            /** Location */
            loc: (string | number)[];
            /** Message */
            msg: string;
            /** Error Type */
            type: string;
            /** Input */
            input?: unknown;
            /** Context */
            ctx?: Record<string, never>;
        };
        /** WorkModelFact */
        WorkModelFact: {
            /**
             * Values
             * @description svi načini rada koje oglas nudi
             */
            values: ("remote" | "hybrid" | "on_site")[];
            /**
             * Quote
             * @description kratak doslovan citat iz oglasa koji to kaže, prepisan znak po znak
             */
            quote: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    get_cv_score_api_v1_jobs__post: {
        parameters: {
            query?: never;
            header?: {
                /** @description The key of a paid pass */
                "X-License-Key"?: string;
                /** @description A random UUID the client keeps, to count free analyses */
                "X-Install-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AnalyzeRequest"];
            };
        };
        responses: {
            /** @description The analysis */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "score": 64,
                     *       "requirements": [
                     *         {
                     *           "text": "Python",
                     *           "importance": "must_have",
                     *           "status": "met",
                     *           "evidence": "5 years of Python"
                     *         },
                     *         {
                     *           "text": "FastAPI in production",
                     *           "importance": "must_have",
                     *           "status": "partial",
                     *           "evidence": "built a FastAPI prototype"
                     *         },
                     *         {
                     *           "text": "Kubernetes",
                     *           "importance": "nice_to_have",
                     *           "status": "missing"
                     *         }
                     *       ],
                     *       "strengths": [
                     *         "Five years of Python"
                     *       ],
                     *       "gaps": [
                     *         "No Kubernetes experience"
                     *       ],
                     *       "suggestions": [
                     *         "Describe what your FastAPI prototype did and who used it"
                     *       ],
                     *       "flags": []
                     *     }
                     */
                    "application/json": components["schemas"]["AnalyzeResult"];
                };
            };
            /** @description The injection guard flagged the input */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description No token, or one that is invalid, expired or revoked */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Only on a server that charges: the plan does not cover this request */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unknown or expired id */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The body or the two texts together are too large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The body failed validation */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many requests or tokens from this client, or a provider rate limit */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unexpected error */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider refused the request or the model reply was invalid */
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The daily budget is spent, or a provider or the license check is unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider timed out */
            504: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_cv_score_jobs__post: {
        parameters: {
            query?: never;
            header?: {
                /** @description The key of a paid pass */
                "X-License-Key"?: string;
                /** @description A random UUID the client keeps, to count free analyses */
                "X-Install-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AnalyzeRequest"];
            };
        };
        responses: {
            /** @description The analysis */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "score": 64,
                     *       "requirements": [
                     *         {
                     *           "text": "Python",
                     *           "importance": "must_have",
                     *           "status": "met",
                     *           "evidence": "5 years of Python"
                     *         },
                     *         {
                     *           "text": "FastAPI in production",
                     *           "importance": "must_have",
                     *           "status": "partial",
                     *           "evidence": "built a FastAPI prototype"
                     *         },
                     *         {
                     *           "text": "Kubernetes",
                     *           "importance": "nice_to_have",
                     *           "status": "missing"
                     *         }
                     *       ],
                     *       "strengths": [
                     *         "Five years of Python"
                     *       ],
                     *       "gaps": [
                     *         "No Kubernetes experience"
                     *       ],
                     *       "suggestions": [
                     *         "Describe what your FastAPI prototype did and who used it"
                     *       ],
                     *       "flags": []
                     *     }
                     */
                    "application/json": components["schemas"]["AnalyzeResult"];
                };
            };
            /** @description The injection guard flagged the input */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description No token, or one that is invalid, expired or revoked */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Only on a server that charges: the plan does not cover this request */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unknown or expired id */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The body or the two texts together are too large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The body failed validation */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many requests or tokens from this client, or a provider rate limit */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unexpected error */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider refused the request or the model reply was invalid */
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The daily budget is spent, or a provider or the license check is unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider timed out */
            504: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    tailor_cv_api_v1_jobs_tailor_post: {
        parameters: {
            query?: never;
            header?: {
                /** @description The key of a paid pass */
                "X-License-Key"?: string;
                /** @description A random UUID the client keeps, to count free analyses */
                "X-Install-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TailorRequest"];
            };
        };
        responses: {
            /** @description The suggested edits */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "edits": [
                     *         {
                     *           "original": "I built a FastAPI prototype for internal reporting.",
                     *           "suggested": "Built a FastAPI prototype for internal reporting.",
                     *           "reason": "Leads with the work the ad asks for",
                     *           "requirement": "FastAPI in production",
                     *           "flagged": []
                     *         }
                     *       ],
                     *       "missing": [
                     *         "Kubernetes"
                     *       ]
                     *     }
                     */
                    "application/json": components["schemas"]["TailorResponse"];
                };
            };
            /** @description The injection guard flagged the input */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description No token, or one that is invalid, expired or revoked */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Only on a server that charges: the plan does not cover this request */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The body or the two texts together are too large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The body failed validation */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many requests or tokens from this client, or a provider rate limit */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unexpected error */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider refused the request or the model reply was invalid */
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The daily budget is spent, or a provider or the license check is unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider timed out */
            504: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    tailor_cv_jobs_tailor_post: {
        parameters: {
            query?: never;
            header?: {
                /** @description The key of a paid pass */
                "X-License-Key"?: string;
                /** @description A random UUID the client keeps, to count free analyses */
                "X-Install-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TailorRequest"];
            };
        };
        responses: {
            /** @description The suggested edits */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "edits": [
                     *         {
                     *           "original": "I built a FastAPI prototype for internal reporting.",
                     *           "suggested": "Built a FastAPI prototype for internal reporting.",
                     *           "reason": "Leads with the work the ad asks for",
                     *           "requirement": "FastAPI in production",
                     *           "flagged": []
                     *         }
                     *       ],
                     *       "missing": [
                     *         "Kubernetes"
                     *       ]
                     *     }
                     */
                    "application/json": components["schemas"]["TailorResponse"];
                };
            };
            /** @description The injection guard flagged the input */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description No token, or one that is invalid, expired or revoked */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Only on a server that charges: the plan does not cover this request */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The body or the two texts together are too large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The body failed validation */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many requests or tokens from this client, or a provider rate limit */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unexpected error */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider refused the request or the model reply was invalid */
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The daily budget is spent, or a provider or the license check is unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider timed out */
            504: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    draft_cover_letter_api_v1_jobs_cover_letter_post: {
        parameters: {
            query?: never;
            header?: {
                /** @description The key of a paid pass */
                "X-License-Key"?: string;
                /** @description A random UUID the client keeps, to count free analyses */
                "X-Install-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CoverLetterRequest"];
            };
        };
        responses: {
            /** @description The draft */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "letter": "Dear Hiring Manager,\n\nI built a FastAPI prototype for internal reporting.\n\n[why this company interests you]",
                     *       "removed": [],
                     *       "flagged": []
                     *     }
                     */
                    "application/json": components["schemas"]["CoverLetterResponse"];
                };
            };
            /** @description The injection guard flagged the input */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description No token, or one that is invalid, expired or revoked */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Only on a server that charges: the plan does not cover this request */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The body or the two texts together are too large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The body failed validation */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many requests or tokens from this client, or a provider rate limit */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unexpected error */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider refused the request or the model reply was invalid */
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The daily budget is spent, or a provider or the license check is unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider timed out */
            504: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    draft_cover_letter_jobs_cover_letter_post: {
        parameters: {
            query?: never;
            header?: {
                /** @description The key of a paid pass */
                "X-License-Key"?: string;
                /** @description A random UUID the client keeps, to count free analyses */
                "X-Install-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CoverLetterRequest"];
            };
        };
        responses: {
            /** @description The draft */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "letter": "Dear Hiring Manager,\n\nI built a FastAPI prototype for internal reporting.\n\n[why this company interests you]",
                     *       "removed": [],
                     *       "flagged": []
                     *     }
                     */
                    "application/json": components["schemas"]["CoverLetterResponse"];
                };
            };
            /** @description The injection guard flagged the input */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description No token, or one that is invalid, expired or revoked */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Only on a server that charges: the plan does not cover this request */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The body or the two texts together are too large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The body failed validation */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many requests or tokens from this client, or a provider rate limit */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unexpected error */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider refused the request or the model reply was invalid */
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The daily budget is spent, or a provider or the license check is unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider timed out */
            504: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    upload_cv_api_v1_cv_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /** Format: binary */
                    file: string;
                };
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CvResponse"];
                };
            };
            /** @description The injection guard flagged the CV */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description No token, or one that is invalid, expired or revoked */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Sent by a web page that is not allowed */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The file or the body is too large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not a PDF or DOCX */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description No usable text in the file */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many requests or tokens from this client, or a provider rate limit */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unexpected error */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider refused the request or the model reply was invalid */
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Busy, the daily budget is spent or the guard is unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider timed out */
            504: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_cv_api_v1_cv__cv_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                cv_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CvResponse"];
                };
            };
            /** @description No token, or one that is invalid, expired or revoked */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unknown or expired id */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    delete_cv_api_v1_cv__cv_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                cv_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description No token, or one that is invalid, expired or revoked */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    read_job_url_api_v1_analyze_url_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["JobUrlRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobUrlResponse"];
                };
            };
            /** @description The injection guard flagged the input */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description No token, or one that is invalid, expired or revoked */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The body or the two texts together are too large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description INVALID_REQUEST, URL_NOT_ALLOWED, URL_SITE_REFUSED, URL_UNSUPPORTED_CONTENT, URL_TOO_LARGE or URL_NO_JOB_TEXT */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many requests or tokens from this client, or a provider rate limit */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unexpected error */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description URL_FETCH_FAILED, or the guard refused or answered badly */
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description URL_FETCH_BUSY, DAILY_BUDGET_REACHED or the guard is unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A provider timed out */
            504: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_plan_api_v1_plan_get: {
        parameters: {
            query?: never;
            header?: {
                /** @description The key of a paid pass */
                "X-License-Key"?: string;
                /** @description A random UUID the client keeps, to count free analyses */
                "X-Install-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlanResponse"];
                };
            };
            /** @description No token, or one that is invalid, expired or revoked */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The license key could not be checked */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    create_session_api_v1_session_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionResponse"];
                };
            };
            /** @description Sent by a web page that is not allowed */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many tokens for this client */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    delete_session_api_v1_session_delete: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description No token, or one that is invalid, expired or revoked */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_health_health_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HealthResponse"];
                };
            };
        };
    };
    get_stats_stats_get: {
        parameters: {
            query?: never;
            header?: {
                authorization?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StatsResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
}
