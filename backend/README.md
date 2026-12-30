# Job Assistant — Backend

FastAPI service that takes a job posting and a CV, checks the input for prompt injection, and asks
DeepSeek for a structured fit analysis.

See the [root README](../README.md) for the full project — this file covers the backend only.

## Run with Docker

The quickest way to run the backend; it needs only Docker with Compose. From the repository root:

```bash
cp -n backend/.env.example backend/.env # keeps an existing .env; fill in both keys
docker compose up --build
```

The API is published on <http://127.0.0.1:8000> only, which is what the extension expects. `.env`
is passed to the container at run time and is not part of the image; after editing it, run
`docker compose up -d` again. Stop with `docker compose down`, which also resets the in-memory rate
limits and token budget. The healthcheck only requests `GET /health`, so it shows that the server
answers, not that the providers work.

Compose covers the backend only. Load the **extension** by hand: `chrome://extensions` → Developer
mode → Load unpacked → the `extension/` folder.

For development, with reload and tests, use the manual setup below.

## Quick start

```bash
cp .env.example .env     # then fill in both keys
uv sync
uv run uvicorn job_assistant.main:app --reload --port 8000
```

- API: <http://127.0.0.1:8000>
- Interactive docs: <http://127.0.0.1:8000/docs> (see [API documentation](#api-documentation))

Port **8000** is what the Chrome extension expects.

## Configuration

All settings come from environment variables, loaded from `backend/.env` by
[`config.py`](src/job_assistant/config.py).

| Variable | Required | Default | Purpose |
|----------|----------|---------|---------|
| `DEEPSEEK_API_KEY` | **yes** | — | DeepSeek analysis. Get one at <https://platform.deepseek.com/> |
| `TYPESAFE_API_KEY` | **yes** | — | TypeSafe prompt-injection guard. Get one at <https://typesafe.ai/> |
| `INJECTION_THRESHOLD` | no | `0.3` | Reject input when the guard's injection probability (0 to 1) is above this; lower is stricter |
| `ALLOWED_ORIGINS` | no | empty | Comma-separated web origins allowed to call the API from a browser; `*` is refused |
| `DAILY_TOKEN_BUDGET` | no | `2000000` | DeepSeek tokens for all clients together per UTC day; `0` refuses every request |
| `TOKEN_SIGNING_KEY` | no | random per start | Signs [session tokens](#authentication); at least 32 characters |
| `REVOKED_TOKENS_FILE` | with a key | empty | File that remembers revoked sessions; must be writable |
| `TOKEN_TTL_SECONDS` | no | `86400` | How long a token is valid, 60 seconds to 7 days |
| `RATE_LIMIT_PER_MINUTE` / `_PER_DAY` | no | `20` / `200` | Requests per session, per paid endpoint |
| `IP_RATE_LIMIT_PER_MINUTE` / `_PER_DAY` | no | `60` / `600` | Requests per client IP, all sessions together |
| `SESSION_RATE_LIMIT_PER_MINUTE` / `_PER_DAY` | no | `10` / `100` | Tokens issued per client IP |
| `CALLER_DAILY_TOKEN_BUDGET` | no | `200000` | DeepSeek tokens per session per UTC day |
| `STATS_TOKEN` | no | empty | Bearer token for `GET /stats`; the endpoint is off without it |
| `DEEPSEEK_INPUT_PRICE_PER_MILLION` | no | `0.3` | USD, only for the cost estimate in `GET /stats` |
| `DEEPSEEK_OUTPUT_PRICE_PER_MILLION` | no | `1.2` | USD, only for the cost estimate in `GET /stats` |
| `DEEPSEEK_MODEL` | no | `deepseek-flash` | DeepSeek model name |
| `DEEPSEEK_BASE_URL` | no | `https://api.deepseek.com` | DeepSeek API address |
| `DEEPSEEK_TIMEOUT_SECONDS` | no | `60` | Seconds per HTTP operation to DeepSeek |
| `DEEPSEEK_MAX_RETRIES` | no | `1` | Retries of a failed DeepSeek call |
| `TYPESAFE_TIMEOUT_SECONDS` | no | `5` | Seconds per HTTP operation to TypeSafe |
| `TYPESAFE_MAX_RETRIES` | no | `1` | Retries of a failed TypeSafe call |
| `MAX_BODY_BYTES` | no | `1048576` | Largest request body; raise it along with `MAX_FIELD_CHARS` |
| `MAX_FIELD_CHARS` | no | `60000` | Longest `text` or `cv_text`; the extension also trims to 60,000 |
| `MAX_INPUT_TOKENS` | no | `60000` | Estimated tokens (0.6 per character) for both texts together |
| `BILLING_ENABLED` | no | `false` | Turns on [plans and payment](#plans-and-payment) |
| `USAGE_DB_FILE` | with billing | empty | SQLite file with the counts; must be writable and outlive restarts |
| `POLAR_ORGANIZATION_ID` / `POLAR_BENEFIT_ID` | with billing | empty | Public ids of the Polar organization and of the pass's license key benefit |
| `CHECKOUT_URL` | with billing | empty | The https checkout link that clients open |
| `POLAR_API_URL` | no | `https://api.polar.sh` | Or `https://sandbox-api.polar.sh` for test payments |
| `PRO_PRICE` | no | empty | Price shown before the checkout, for example `€5`; Polar charges what is set there |
| `FREE_ANALYSES_PER_WEEK` | no | `5` | Per installation, per week from Monday (UTC) |
| `FREE_ANALYSES_PER_NETWORK_PER_WEEK` | no | `20` | For all free users of one IP address (IPv6: /64) together |
| `FREE_DRAFTS_PER_MONTH` | no | `1` | CV edits, and as many cover letters, per installation and calendar month (UTC); `0` means they need a pass |
| `FREE_DRAFTS_PER_NETWORK_PER_MONTH` | no | `4` | The same for all free users of one IP address together |
| `PRO_ANALYSES_PER_MONTH` | no | `100` | Per pass key and calendar month |
| `PRO_DRAFTS_PER_MONTH` | no | `30` | CV edits, and as many cover letters, per pass key and calendar month |
| `LOG_LEVEL` | no | `INFO` | `DEBUG`, `INFO`, `WARNING`, `ERROR` or `CRITICAL`, for the application's own logs |

Copy [`.env.example`](.env.example) to `.env` and fill in both keys. `.env` is gitignored — never
commit real keys.

### How config is loaded

```python
# src/job_assistant/config.py
BASE_DIR = Path(__file__).resolve().parent.parent.parent  # -> backend/
```

The path to `.env` is anchored to `__file__`, **not** the current working directory, so the service
behaves the same however you launch it.

The settings that hold the API keys are built **lazily**, via `get_settings()`, rather than at
import:

```python
def get_settings() -> Settings:
    return Settings()
```

This matters — it means importing any module works with no credentials present, so tests and
tooling never need keys. If you ever move `Settings()` to module level, you break that guarantee and
the test suite will tell you.

### Allowed origins (CORS)

No web origin is allowed by default. **The Chrome extension needs no entry, whatever ID Chrome
gives your unpacked copy**: its `manifest.json` has `host_permissions` for
`http://127.0.0.1:8000/*`, so Chrome does not apply CORS to its requests. `/docs` needs none either,
because it is served by the backend itself.

To let a web page call the API, add its origin (scheme, host and port, without a path) to
`ALLOWED_ORIGINS` in `.env` and restart the server:

```bash
ALLOWED_ORIGINS=http://localhost:5173,https://app.example.com
```

If Chrome ever blocks the extension with a CORS error, for example after the backend moves to a host
that is missing from `host_permissions`, fix `host_permissions`. As a fallback, add
`chrome-extension://<id>` here, using the ID shown in `chrome://extensions`.

CORS is enforced by browsers only. It is not authentication: `curl` or any other program can still
call the API.

Every response also carries `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and
`Referrer-Policy: no-referrer`.

### Behaviour worth knowing

- **A bad configuration stops the server at startup.** A missing or empty key is reported by
  variable name (`Configuration error: missing required variable(s): DEEPSEEK_API_KEY. ...`), and
  uvicorn exits. A valid configuration is logged at startup with the keys masked.
- **Name mapping is automatic.** The field `deepseek_api_key` reads `DEEPSEEK_API_KEY`. A typo on
  either side produces an `AttributeError` at call time — `tests/test_config.py` guards this.
- **Real environment variables beat `.env`.** Production can override without touching the file.

## API

### API documentation

With the server running, <http://127.0.0.1:8000/docs> shows the endpoints with their descriptions,
request and response examples and every error status, and can send requests. **A `POST /jobs/`
sent from there is a real, paid analysis.** The raw schema is at `/openapi.json`, and `/redoc`
shows it in another layout. The `/docs` page loads its scripts from a CDN, so the browser needs
internet access.

The docs are **not disabled in production**: the source is public in the repository, so hiding the
schema would protect nothing. Paid endpoints need a [token](#authentication); the **Authorize**
button takes the one `POST /api/v1/session` returns.

### Authentication

The paid endpoints (`POST /jobs/`, `/jobs/tailor`, `/jobs/cover-letter`, their `/api/v1` forms,
`POST /api/v1/analyze-url` and `/api/v1/cv`, including reading and deleting a CV) need
`Authorization: Bearer <token>`, and answer `401` `UNAUTHORIZED` without a valid one. The extension
and the web client get and renew tokens by themselves.

| Route | Does |
|-------|------|
| `POST /api/v1/session` | `201` with `token`, `token_type`, `expires_in_seconds`. With a still valid token in the header, the same session continues (for at most 30 days) |
| `DELETE /api/v1/session` | Revokes the session of the token sent, renewed tokens included; `204` |

```bash
TOKEN=$(curl -sX POST http://127.0.0.1:8000/api/v1/session | python3 -c 'import json,sys; print(json.load(sys.stdin)["token"])')
curl -H "Authorization: Bearer $TOKEN" -F "file=@cv.pdf" http://127.0.0.1:8000/api/v1/cv
```

**The scheme: anonymous session tokens.** A token holds a random session id, its start and expiry
times and an HMAC-SHA256 signature. There is no sign-up and no personal data. Issued tokens are not
stored at all; for a revoked session a SHA-256 hash of its id is kept. Tokens are never logged.

**What it does not do.** Anyone can ask for a token, so it does **not** say who is calling and does
**not** keep strangers out. An attacker can get new tokens to escape the per-session limits. What
bounds them is, in order: the limit on tokens issued per IP, the per-IP request limits, the daily
token budget for the whole server, and the spending limit or prepaid balance at the providers. An
attacker with many addresses gets past the first two and can use up the server's daily budget,
which stops the service for everyone until midnight UTC. What the token adds: each person behind a
shared address gets their own share, a caller's limits follow them to another address, an uploaded
CV is readable only by its session, and one session can be cut off.

A token is a bearer credential: whoever copies it can use it until it expires. Send it over HTTPS
anywhere but on your own computer.

**Rejected alternatives**

- **API keys** handed to known clients: a public web page or an extension cannot keep a key secret,
  so it would identify nobody, and every user would need setup.
- **Email magic link:** a real account boundary, but needs a mail service, stored addresses and more
  code, for no feature that needs an account yet. It can be added later, for history (**MOB-005**).
- **Passwords:** storage, resets and breaches are a large risk surface with nothing to show for it.
- **Stored opaque tokens** (a database of hashes) instead of signed ones: needs persistence the
  project does not have, only to do what an expiry and a short revocation list do.

**Keys and revocation.** Nothing needs to be configured. Without `TOKEN_SIGNING_KEY`, each start
makes a random key, so a restart (or `--reload`) ends all sessions, revoked or not, and clients get
new tokens unnoticed (an uploaded CV is gone then anyway). There is **no default key**. To keep
tokens valid across restarts, set the key from a secret manager or `.env`, **and**
`REVOKED_TOKENS_FILE`; the server refuses to start with a key and no file, as a restart would
otherwise bring revoked sessions back. Changing the key ends every session. In Docker the file must
be on a volume writable by user 10001. The file gains one line per revocation and is not trimmed.
Revocations are read at start, so more than one process would not see each other's.

### Plans and payment

Off by default: on your own server you already pay the providers, so everything is unlimited and
nothing below applies. With `BILLING_ENABLED=true`:

| | Free | 30-day pass |
|---|---|---|
| Analyses | 5 a week | 100 a month |
| CV edits, cover letters | 1 a month each | 30 a month each |
| Payment | | once, no renewal; €5 suggested |

A pass is valid for 30 days but its uses are counted per calendar month, so one that runs over the
end of a month can use up to twice these numbers.

Reading an ad from an address and uploading a CV stay free; they are rate limited as before.

**How it works.** There are no accounts. [Polar](https://polar.sh) is the merchant of record: it
takes the payment, handles sales tax and gives the buyer a license key. The client sends the key as
`X-License-Key`, and the server asks Polar whether it is valid
([`clients/polar_client.py`](src/job_assistant/clients/polar_client.py)). That needs no payment
secret and no webhook. The answer is reused for an hour, so a refund takes effect within one. If
Polar is down, a key that was valid goes on working for 24 hours, unless the server restarts. A key
that is refused or has expired falls back to the free plan.

**Counting** ([`services/plans.py`](src/job_assistant/services/plans.py)). A free use counts
for the random UUID in `X-Install-Id` (or the session without one) *and* for the network. The first
can be reset by reinstalling, or by reloading the web page, which keeps none; the second bounds that.
People behind one address share the 20 analyses and the 4 of each draft. A use is counted before the work starts, so parallel requests
cannot exceed the limit, and given back if the work fails. The file holds HMACs made with
`TOKEN_SIGNING_KEY`, never the key, UUID or address. Changing `TOKEN_SIGNING_KEY` resets the counts.

`GET /api/v1/plan`, with the same headers, returns the plan, what is left and the checkout link.
Refusals:

| `code` | Status | When |
|--------|--------|------|
| `FREE_LIMIT_REACHED` / `FREE_NETWORK_LIMIT_REACHED` | `402` | The free analyses of this installation or network are used |
| `FREE_DRAFT_LIMIT_REACHED` | `402` | The month's free CV edits or cover letter of this installation or network are used |
| `PRO_REQUIRED` | `402` | CV edits or a cover letter without a pass, if `FREE_DRAFTS_PER_MONTH=0` |
| `PRO_LIMIT_REACHED` | `402` | The pass's monthly limit is reached |
| `LICENSE_CHECK_UNAVAILABLE` | `503` | Polar gave no usable answer |

**Setting it up**

1. In Polar (try its sandbox first), create a one-time product with a **License Keys** benefit that
   expires after **30 days** (the clients say "30-day pass"). Do not limit activations: this server
   does not activate keys. Polar reviews "resume tools" and AI content tools more closely before it
   accepts them.
2. Set the variables above, plus `TOKEN_SIGNING_KEY` and `REVOKED_TOKENS_FILE`. A missing one stops
   the server at startup.
3. In Docker, put `USAGE_DB_FILE` on a volume writable by user 10001.
4. Behind a reverse proxy, run uvicorn with `--proxy-headers` and `--forwarded-allow-ips` set to the
   proxy. Otherwise all users look like one network and share 20 free analyses a week.
5. Raise `DAILY_TOKEN_BUDGET` with sales: it is one budget for everybody, so free users can use up
   what paying users need. `CALLER_DAILY_TOKEN_BUDGET` also applies to paying users, and allows
   roughly 20 analyses a day.

### `POST /jobs/`

The current path is `POST /api/v1/jobs/`. `/jobs/`, which the extension uses, is a deprecated alias
kept for one release: the same handler, sharing one rate limit. `/api/v1/jobs/tailor` and
`/jobs/tailor` are paired the same way. The other mentions of `/jobs/` in this file apply to both.

**Request**

```json
{ "text": "job posting text", "cv_text": "CV as plain text", "language": "en" }
```

`language` is optional and sets the language of the result, whatever the languages of the CV and
job ad: `en` (the default), `bs`, `hr` or `sr` (Latin script). Any other value is a `422`. JSON keys
and codes stay in English, and `evidence` stays as written in the CV.

`cvText` is a deprecated alias for `cv_text`, still accepted for the current extension. Send one of
the two, not both. Other keys are rejected.

Other clients may also send:

| Field | Instead of | Notes |
|-------|------------|-------|
| `job.description` | `text` | Same limits. **Takes precedence** when both are sent |
| `cv_id` | `cv_text` | From [`POST /api/v1/cv`](#cv-upload-apiv1cv). Sending both is a `422`; unknown or expired is `404` `CV_NOT_FOUND` |

`job_facts: true` also reads the job's conditions from the ad (see [Job facts](#job-facts)).

```json
{ "job": { "title": "Backend developer", "description": "job posting text" }, "cv_id": "..." }
```

`job` may also carry `title`, `company`, `location` (500 characters each) and `url` (2,000). They are
accepted for later use only: not analysed, sent to a provider, fetched or stored.

**Limits**

| What | Limit | Over or under it |
|------|-------|------------------|
| `text` | 20 to 60,000 characters | `422` |
| `cv_text` | 50 to 60,000 characters | `422` |
| `text` and `cv_text` together | 100,000 characters (estimated 60,000 tokens) | `413` |
| Request body | 1,048,576 bytes (1 MiB) | `413` |

The maximums and the body size are the defaults of `MAX_FIELD_CHARS`, `MAX_INPUT_TOKENS` and
`MAX_BODY_BYTES`. Surrounding whitespace does not count towards the minimums. Rejected requests make no provider call.

**Response** — `200 OK`

```json
{
  "score": 75,
  "requirements": [
    { "text": "Python", "importance": "must_have", "status": "met", "evidence": "5 years of Python" },
    { "text": "Kubernetes", "importance": "nice_to_have", "status": "missing", "evidence": null }
  ],
  "strengths": ["Python", "FastAPI"],
  "gaps": ["No Kubernetes experience"],
  "suggestions": ["Add measurable outcomes to your last role"],
  "flags": []
}
```

#### Requirements and the score

`requirements` lists what the job ad asks for, including experience, education, spoken languages
and work authorisation. Each entry has `text`, `importance` (`must_have` or `nice_to_have`),
`status` (`met`, `partial` or `missing`) and `evidence` (a quote from the CV, or `null`).

The model proposes the statuses and quotes; the code then checks them
([`services/requirements.py`](src/job_assistant/services/requirements.py)):

- A quote must appear in the CV. Only whitespace differences are ignored, and it may not begin or
  end inside a word. Otherwise it is removed.
- `met` without a verified quote becomes `partial`. `missing` never carries a quote.
- A quote is at most 200 characters.
- The list and the importances come from the job ad extraction alone. A requirement the comparison
  says nothing about is `missing`.

`score = round(100 * sum(weight * credit) / sum(weight))`, rounded half up, with weight 3 for
`must_have` and 1 for `nice_to_have`, and credit 1 for `met`, 0.5 for `partial` and 0 for
`missing`. The same statuses always give the same score. The statuses themselves come from the
model and can differ between runs.

When the ad states no clear requirements, `requirements` is empty and `score` is `0`, which means
"not scored", not a bad match. The extension shows a message instead of the number.

A quote being in the CV does not show that it proves the requirement; that is still the model's
judgement.

#### Job facts

With `job_facts: true` one more DeepSeek call reads, from the ad alone, the work model, locations,
salary, seniority, contract type and required languages. They are returned in `facts`, each with a
quote from the ad; `null` or an empty list means "not stated". The code drops a fact whose quote is
not in the ad, and a salary's currency, period or gross/net basis that its quote does not name
([`services/job_facts.py`](src/job_assistant/services/job_facts.py)). The server compares nothing
and receives no preferences. The extension does not currently ask for facts. `facts` is `null` when not asked for or when
it could not be read; the analysis is returned either way. The score does not depend on it.

### `POST /jobs/tailor`

Suggests edits of the CV for one job ad. The body is that of `POST /jobs/` plus `requirements`: 1 to
30 entries with `text` (at most 500 characters), `importance` and `status`, as returned by the
analysis (`evidence` is ignored). The three inputs together share the combined limit above.

```json
{
  "edits": [
    { "original": "...", "suggested": "...", "reason": "...", "requirement": "Python", "flagged": [] }
  ],
  "missing": ["Kubernetes"]
}
```

The CV, the job ad and the requirement texts are each checked by the guard. The model's proposals
are then checked in code ([`services/tailor.py`](src/job_assistant/services/tailor.py)):

- `original` must be in the CV (only whitespace differences are ignored), 10 to 600 characters.
- `flagged` lists every word and number of `suggested` that is not in the CV, apart from articles,
  prepositions and the like. It therefore also lists harmless new words and inflections.
- An edit is dropped if it is for a missing requirement, or adds a word of one.
- At most 8 edits.

`missing` repeats the missing requirements, for the client to ask the user about. If all are
missing, no provider is called. `suggested` is in the language of the original CV line; `language`
applies to `reason`. The check cannot tell whether words that are all in the CV were combined into a
new claim, so the user has to read each edit.

It has the same per-client limits as `POST /jobs/`, counted separately, and the same daily budget.

### `POST /jobs/cover-letter`

Drafts a cover letter. The body is that of `POST /jobs/tailor` plus the optional `tone` (`formal`,
the default, or `friendly`) and `length` (`full`, the default, or `short`); `language` sets the
language of the letter. It has the same guard, size limits and daily budget, and its own per-client
counts. Nothing is paid for unless at least one requirement is `met`.

```json
{ "letter": "...[why this company interests you]...", "removed": ["..."], "flagged": ["Globex"] }
```

Only the `met` requirements are given to the model. The draft is then checked in code
([`services/cover_letter.py`](src/job_assistant/services/cover_letter.py)):

- A sentence with a number that is not in the CV, or with a word of a `missing` requirement that is
  not in the CV, is moved from `letter` to `removed`.
- Names (words with digits or inner capitals, and capitalised words inside a sentence) that are not
  in the CV are listed in `flagged`. The company being applied to is normally one of them.
- `[placeholders]` are not checked.
- A `short` draft is at most 900 characters and a `full` one 3,000. A longer reply is asked for
  again once, then answered with 502.

The checks do not understand the text: a false claim that has no new number, name or missing
requirement passes, and so does a number written as a word. `partial` requirements are not checked.
An innocent sentence that shares a word with a missing requirement is removed. The user has to read
the draft.

### Job ad from an address: `POST /api/v1/analyze-url`

Takes `{ "url": "https://..." }` and returns `url` (after redirects), `title`, `company`,
`location` (each may be `null`), `text` and `source`. It does **not** analyse: send `text` to
`POST /api/v1/jobs/`. That way the user sees what was taken from the page before it is used, the CV
is not part of this request, and there is one analysis endpoint. The extension keeps reading the
page in the browser, which works on pages behind a sign-in where a server cannot.

The ad is taken from the page's `JobPosting` JSON-LD or microdata, then from the ad's element on
dzobs.com and helloworld.rs, and otherwise from the main content without navigation, footers and
cookie banners (`source`: `job_posting` or `page_content`). The text must pass the
[injection guard](#prompt-injection-guard). Results are kept in memory by address for 10 minutes,
at most 100.

| `code` | Status | When |
|--------|--------|------|
| `URL_NOT_ALLOWED` | `422` | Not a public http(s) address on the default port |
| `URL_SITE_REFUSED` | `422` | The site refuses automated access; the message says to paste the text |
| `URL_UNSUPPORTED_CONTENT` | `422` | Not HTML, or compressed although asked not to be |
| `URL_TOO_LARGE` | `422` | Over 2 MiB, or more text than `MAX_FIELD_CHARS` |
| `URL_NO_JOB_TEXT` | `422` | Under 200 characters found, for example on a page drawn by JavaScript |
| `URL_FETCH_FAILED` | `502` | No answer within 10 seconds, an error status, or too many redirects |
| `URL_FETCH_BUSY` | `503` | 4 pages are already being fetched |

It has the same per-client limits as `POST /jobs/`, counted separately, and stops when the daily
token budget is spent. The address and the page text are not logged.

#### Threat model

The server fetches an address a stranger typed, so the risk is that it is made to read something
only the server can reach (SSRF).
[`clients/page_fetcher.py`](src/job_assistant/clients/page_fetcher.py) holds the defences:

- `http` and `https` only, on ports 80 and 443, with no user name or password.
- The name is resolved once per request and **every** address must be public. Loopback, private,
  link-local (cloud metadata), carrier-grade NAT, multicast and reserved ranges are refused; of
  IPv6 only global unicast is accepted, without Teredo, 6to4 and documentation ranges.
- The socket connects to a checked address, never to the name again, so DNS rebinding gains
  nothing. TLS still verifies the certificate against the name. Proxy variables are ignored.
- At most 3 redirects, each hop checked the same way, and never from `https` to `http`.
- One 10-second deadline for lookups, `robots.txt` and redirects together; 2 MiB cap; HTML only.
- Only extracted text is returned, never the response. Errors do not say which internal names exist.

Sites are respected: LinkedIn, Indeed and Glassdoor forbid automated access and are never
requested; `robots.txt` is obeyed (one that cannot be read, other than a missing one, counts as a
refusal); `401`, `403`, `429` and sign-in redirects are taken as a refusal. The request names
itself `JobAssistant`, sends no cookies and runs no JavaScript.

What is left: anyone can get a [token](#authentication), so anyone who can reach the API can have it
read public pages from its address, within the rate limit. The server's own **public** address is
not refused, so services exposed on it at port 80 or 443 are reachable as they are to anyone. An
egress firewall is the second line of defence worth having on a deployed server.

### Rate limits and the daily budget

Each analysis costs money, so `POST /jobs/` is limited per session, per IP and by token budgets. Restart the server
after changing a value.

**Per session** (`429`, against bursts): 20 requests per minute and 200 per 24 hours, both as
sliding windows, for each paid endpoint. That is far more than a person reading job ads needs.
Requests without a valid token are counted the same way by client IP. Every request that gets
through counts, including ones later rejected. Rejected (`429`) requests do not.

**Per client IP** (`429`), whatever the tokens: 60 per minute and 600 per 24 hours for each paid
endpoint, and 10 per minute and 100 per 24 hours for new or renewed tokens.

**Per session and day** (`429` `CALLER_BUDGET_REACHED`): 200,000 DeepSeek tokens, about 20
analyses by the estimate below.

**For everyone together** (`503`, against a slow or distributed drain): 2,000,000 DeepSeek tokens
per UTC day, counted from `usage.total_tokens`. Assuming about 10,000 tokens for a typical
analysis, that is roughly 200 a day; this is an estimate, not a measurement, so set the budget from
your own usage and DeepSeek's prices. Once it is spent, neither DeepSeek nor TypeSafe is called
until midnight UTC.

What these limits do **not** do:

- **They are not durable.** All are held in memory, per process: a restart (including every
  `--reload`) sets them to zero, and each extra worker or instance has its own, which multiplies
  the limits. Run one process. Durable limits would need Redis or a database.
- **The budget can be overshot.** Tokens are only known after a call, so calls already in flight
  when it runs out still complete (the two extractions run at the same time). Calls that fail or time out report no usage and are not counted,
  even if DeepSeek bills them. TypeSafe usage is not counted. Keep a spending limit or a low
  prepaid balance at the provider as the hard stop.
- **A session is not a person, nor is an IP.** Anyone can get new tokens, users behind one NAT
  share the per-IP limits, and someone with many addresses gets many. Behind a reverse proxy, the proxy must forward the client address and uvicorn must
  trust it (`--forwarded-allow-ips`), or everyone shares one limit. Uvicorn trusts `127.0.0.1`
  by default, so a program on the same machine can choose its own address with `X-Forwarded-For`.

### Errors

Every error has the same body:

```json
{ "error": { "code": "UPSTREAM_TIMEOUT", "message": "...", "requestId": "<uuid>" } }
```

| Status | `code` | When |
|--------|--------|------|
| `401` | `UNAUTHORIZED` | No token, or an invalid, expired or revoked one |
| `403` | `ORIGIN_NOT_ALLOWED` | A web page that is not allowed asked for a token or uploaded a file |
| `429` | `CALLER_BUDGET_REACHED` | This session's daily token budget is spent; `Retry-After` gives the seconds to midnight UTC |
| `400` | `PROMPT_INJECTION` | The injection guard flagged the input; no DeepSeek call is made |
| `413` | `PAYLOAD_TOO_LARGE` | The body or the combined inputs are over the limit (the upload route has its own, below) |
| `422` | `INVALID_REQUEST` | Body failed validation (e.g. missing `cv_text`, unknown key) |
| `429` | `RATE_LIMITED` | This client is over a request limit; `Retry-After` gives the seconds to wait |
| `429` | `UPSTREAM_RATE_LIMITED` | A provider rate limit; `Retry-After` is passed on when given in seconds |
| `502` | `UPSTREAM_INVALID_RESPONSE` | The model reply was still invalid after one corrective retry |
| `502` | `UPSTREAM_ERROR` | A provider refused the request (e.g. bad key, no balance) |
| `503` | `DAILY_BUDGET_REACHED` | The daily token budget is spent; `Retry-After` gives the seconds to midnight UTC |
| `503` | `UPSTREAM_UNAVAILABLE` | A provider is unreachable or returned a 5xx |
| `504` | `UPSTREAM_TIMEOUT` | A provider timed out |
| `500` | `INTERNAL_ERROR` | Anything unexpected |

Unknown routes and wrong methods use `HTTP_ERROR` with `404` or `405`. `message` is safe to show
to users. `requestId` is also written to the server log.

Every response, successful or not, has an `X-Request-ID` header with the same id. A client may send
its own in that header; only a UUID is accepted, anything else is replaced, so that no free text
reaches the logs.

#### What is accepted from the model

[`AnalysisResponse`](src/job_assistant/schemas/schemas.py) defines the response. Its JSON schema is
put into the DeepSeek prompt, so a field is added, renamed or described there. The extension still
names the fields it shows.

| Field | Items | Otherwise |
|-------|-------|-----------|
| `score` | integer 0–100 | Replaced by the computed score. Still, a missing or non-numeric one is invalid |
| `requirements` | 0 to 30 | Blank ones are dropped; must-haves are put first and the rest after the 30th are cut off |
| `strengths`, `suggestions` | 1 to 8 | None is invalid; after the 8th they are cut off |
| `gaps`, `flags` | 0 to 8 | After the 8th they are cut off |

Blank items are dropped before counting. The prompt asks for 3–5 strengths and suggestions, but
any number within the bounds is accepted. An invalid reply gets one corrective retry, then `502`.

The prompts are in [`clients/prompts/`](src/job_assistant/clients/prompts/). They and the field
descriptions are in Bosnian on purpose: the product targets regional job boards. DeepSeek's
JSON mode (`json_object`) is used; it does not enforce a schema, so the reply is validated here.

### Prompt-injection guard

The CV and the job ad are each checked by TypeSafe before any DeepSeek call. The job ad is scraped
from a third-party page, so it is the more exposed of the two.

The classifier is a second layer, not the only one. Untrusted text is only sent to DeepSeek as the
user message, never put into a system prompt, and each system prompt says to treat it as data.
Neither layer is a guarantee.

**The guard fails closed.** If TypeSafe gives no usable verdict, the request is rejected with the
upstream error from the table above and nothing is sent to DeepSeek. Letting unchecked text through
with a flag would turn a TypeSafe outage into a bypass, and retrying later costs the user little.

Each TypeSafe HTTP operation has a 5 second timeout (`TYPESAFE_TIMEOUT_SECONDS`) and one retry
(`TYPESAFE_MAX_RETRIES`), so a check that keeps timing out gives up after about 10 seconds. The two
inputs are checked at the same time, and no DeepSeek call starts until both have passed.

`INJECTION_THRESHOLD` defaults to `0.3`, stricter than even odds because a missed injection costs
more than a false rejection. It has not been calibrated against a set of payloads (**QA-003**).

### Provider calls

The two guard checks run at the same time, as do the two extractions (the CV's skills and the job
ad's requirements). The
comparison, which receives the CV text, the suggestion check and any rewrite of the suggestions follow in order. Each provider
has one client per process, so connections are reused.

The skills extracted from a CV are cached in memory for 15 minutes (at most 100 CVs, per process),
keyed by a SHA-256 hash of the CV text, so analyzing further job ads with the same CV skips that
call. The CV text is not stored. Both guard checks still run every time.

Every call has a timeout and a retry limit (see the table above). They apply to each call, not to
the analysis as a whole: with the defaults a DeepSeek call that keeps timing out gives up after
about two minutes and the request gets `504`. A failed suggestion check is logged and the
suggestions are kept as they are.

### Logging

The application writes one JSON object per line to stderr, with `timestamp` (UTC), `level`,
`logger` and `message`, plus fields such as sizes in characters, model name, tokens, latency and
outcome. Every line written while a request is handled carries its `requestId`, including uvicorn's
access line. Each DeepSeek call logs its tokens and latency, each guard check its latency, and each
`POST /jobs/` ends with a `request finished` line with the sums (`guard_latency_ms` and
`model_latency_ms` add up the calls, so parallel calls can exceed `latency_ms`). Uvicorn's server and access lines use the same format (the `--reload` supervisor's own
lines stay plain text).

CV text, job text, model output and keys are never logged, and exception messages are left out
because they can quote them. `LOG_LEVEL` does not change the provider libraries' logging: do not
turn on their debug logging (for example with `OPENAI_LOG`), which records request bodies.

There is no separate dev and production default: set `LOG_LEVEL=WARNING` on a deployed server.
The startup and shutdown lines are `INFO`, so that level hides them.

### CV upload: `/api/v1/cv`

For clients that cannot parse files themselves. The extension still parses PDFs in the browser and
does not use these routes yet. The [web client](../web/README.md) does: it sends the returned `cv_id`
in `POST /api/v1/jobs/`.

```bash
curl -F "file=@cv.pdf" http://127.0.0.1:8000/api/v1/cv
```

| Route | Does |
|-------|------|
| `POST /api/v1/cv` | Takes one `multipart/form-data` file in the field `file`; `201` with `cv_id`, `text`, `chars`, `expires_in_seconds` |
| `GET /api/v1/cv/{cv_id}` | Returns the same; `404` `CV_NOT_FOUND` once expired or deleted |
| `DELETE /api/v1/cv/{cv_id}` | Removes the text at once; `204`, also when there is nothing left |

PDF and DOCX are accepted. The declared type and the first bytes must agree;
`application/octet-stream` is decided by the content. The text is NFKC-normalised, stripped of
control and invisible characters, and has its whitespace tidied. It then goes through the
[injection guard](#prompt-injection-guard), and only text that passes is stored.

| Limit | Value | Otherwise |
|-------|-------|-----------|
| File size | 5 MB | `413` `PAYLOAD_TOO_LARGE`, before parsing |
| Pages (PDF) | 20 | `422` `CV_TOO_LONG` |
| Text | 50 characters to `MAX_FIELD_CHARS` | `422` `CV_NO_TEXT` (a scan) or `CV_TOO_LONG` |
| DOCX unpacked | 30 MB, 2,000 entries | `422` `CV_TOO_COMPLEX` |
| Parsing | 10 seconds, 512 MB of memory, 2 at a time | `422` `CV_TOO_COMPLEX` or `503` `CV_PARSER_BUSY` |

Other refusals are `415` `CV_UNSUPPORTED_TYPE`, `422` `CV_UNREADABLE` (damaged) and
`CV_ENCRYPTED` (needs a password). Uploads have the same limits as analyses, counted
separately, and stop when the daily token budget is spent.

#### Storage and privacy

Handling files here means the server receives a personal document and spends CPU and memory on
untrusted input. What is done about it:

- **Retention:** only the extracted text is kept, **in memory, for 1 hour** from the upload (reading
  does not extend it), at most 100 CVs. It is gone earlier after `DELETE`, when newer uploads push
  it out, or on restart. The file itself is dropped after parsing.
- **No disk, no logs:** the upload is buffered in memory and passed to the parser over a pipe. The
  CV is not logged, and `cv_id` is masked in uvicorn's access log. A reverse proxy in front would
  need the same care. The operating system may still swap memory to disk.
- **Parsing** runs in a child process without the API keys, which is killed at the time limit. The
  memory limit does not apply on Windows. This is not a sandbox.
- **Bound to the session:** only the session that uploaded a CV can read, analyse or delete it;
  to any other, the `cv_id` does not exist (`404`). There are no accounts, so a lost session loses
  access, and the CV then just expires.
- **Other web pages:** a browser sends file uploads cross-origin without asking first, so `POST`
  refuses (`403`) an `Origin` that is not this server, a browser extension or in `ALLOWED_ORIGINS`.
- The text is sent to TypeSafe for the guard check, and to DeepSeek only if a client then asks for
  an analysis.

### `GET /health`

```json
{
  "status": "ok",
  "version": "0.1.0",
  "uptime_seconds": 3600,
  "configured": { "deepseek": true, "typesafe": true }
}
```

It answers `200` while the server runs. `status` is `degraded` when a provider key is missing.
`configured` says only that a key is set, not that it works: no provider is called, so the check
costs nothing. The Docker healthcheck uses it.

### `GET /stats`

Today's usage (UTC). It is off (`404`) until `STATS_TOKEN` is set, then needs
`Authorization: Bearer <token>` (`401` otherwise).

```json
{
  "date": "2026-12-29", "requests": 12, "errors": 1, "error_rate": 0.0833,
  "prompt_tokens": 90000, "completion_tokens": 15000, "total_tokens": 105000,
  "estimated_cost_usd": 0.045, "daily_token_budget": 2000000
}
```

`requests` and `errors` count `POST /jobs/`, `POST /jobs/tailor` and `POST /jobs/cover-letter`; an error is any status of 400 or above, rate limiting
included. The cost uses the configured prices and ignores cache discounts, off-peak prices and
TypeSafe. It is an estimate, not a bill. The counters are held in memory and are sufficient for a
single-instance demo only: they reset at midnight UTC and on restart, and more instances would need
Redis or a database.

## Tests

```bash
uv run pytest -v          # tests only
uv run pytest -v --cov    # with coverage, as CI runs it
```

No API keys and no network required. `tests/conftest.py` gives every `TestClient` a session token,
sets dummy keys, ignores `backend/.env`,
and fails any test that tries to open a connection. Tests stub the providers, or replace
`get_analysis_service` through `app.dependency_overrides` with a fake guard and analyzer.

Coverage is measured on `services/` and `schemas/` only, and `--cov` fails below 80% (configured
in `pyproject.toml`). Lint and format checks:

```bash
uv run ruff check .
uv run ruff format --check .
```

```bash
# prove the suite needs no credentials
env -u DEEPSEEK_API_KEY -u TYPESAFE_API_KEY uv run pytest -v
```

| File | Covers |
|------|--------|
| `tests/test_config.py` | Settings load, field-name contract, startup check, configurable values |
| `tests/test_auth.py` | Tokens: every paid route, expiry, renewal, revocation, per-session limits, CV ownership |
| `tests/test_analyze.py` | Response parsing, injection rejection, request validation |
| `tests/test_tailor.py` | CV edits: checks against the CV, flags, limits, guard |
| `tests/test_cover_letter.py` | Cover letter drafts: checks on sample CVs and ads, options, limits, guard |
| `tests/test_requirements.py` | Evidence check, score formula, requirement merging |
| `tests/test_guard.py` | Guard threshold, timeout, fail-closed behaviour, untrusted-data note |
| `tests/test_errors.py` | Error contract, corrective retry, score clamping, provider failures |
| `tests/test_limits.py` | Length limits, unknown keys, body size ceiling, `cvText` alias |
| `tests/test_job_url.py` | Address checks and SSRF cases, pinning, redirects, robots.txt, extraction, the route |
| `tests/test_cors.py` | Origin allowlist, preflight, security headers |
| `tests/test_cv_upload.py` | CV upload, parsing limits, storage and expiry, with generated PDF and DOCX files |
| `tests/test_rate_limit.py` | Per-client limits, daily token budget |
| `tests/test_stats.py` | Request ids, token and latency sums, `GET /stats`, day rotation |
| `tests/test_logging.py` | Log format and level, no CV or job text in logs |
| `tests/test_main.py` | The app factory, `/health`, the OpenAPI schema and its examples |
| `tests/test_provider_calls.py` | Concurrency, timeouts and retries, client reuse, CV skills cache |
| `tests/test_network.py` | Connections are blocked during tests |
| `tests/test_injection_suite.py` | Injection payloads with faked providers; lists what this does not catch |
| `tests/test_injection_live.py` | The same payloads against the real providers; skipped unless opted in, costs money |

## Layout

```
src/job_assistant/
├── main.py             # FastAPI app, CORS, router registration
├── config.py           # settings — the single source of configuration
├── startup.py          # configuration check and summary at startup
├── auth.py             # signed session tokens and revocations
├── errors.py           # application exceptions
├── logs.py             # JSON log format and level
├── budget.py           # daily DeepSeek token budget and usage counts
├── request_context.py  # request id and per-request sums
├── concurrency.py      # runs two provider calls at once
├── skills_cache.py     # recent CV skills, in memory
├── cv_store.py         # uploaded CV texts, in memory with a time limit
├── api/errors.py       # exception handlers and the error body
├── api/auth.py         # the auth dependency and /api/v1/session
├── api/origin.py       # refuses other web pages
├── api/health.py       # GET /health
├── api/stats.py        # GET /stats
├── api/request_id.py   # X-Request-ID and the request summary line
├── api/openapi.py      # metadata, examples and error responses shown in /docs
├── api/limits.py       # request body size ceiling
├── api/rate_limit.py   # per-session and per-IP request limits
├── api/security.py     # security response headers
├── api/v1/analyze.py   # POST /jobs/
├── api/v1/tailor.py    # POST /jobs/tailor
├── api/v1/cover_letter.py  # POST /jobs/cover-letter
├── api/v1/cv.py        # /api/v1/cv
├── api/v1/job_url.py   # POST /api/v1/analyze-url
├── schemas/            # request/response models
├── clients/            # external providers: deepseek, typesafe; fetching a job page
└── services/           # orchestration: guard, then analyse, then parse
```

The rule of thumb: `clients/` talks to the outside world, `services/` orchestrates, `api/` handles
HTTP, and `config.py` is the only place that reads the environment.

## Adding configuration

1. Add a field to one of the settings classes (`Settings` for secrets) in [`config.py`](src/job_assistant/config.py) — no default makes it
   required.
2. Add the variable to [`.env.example`](.env.example) with a placeholder and a comment.
3. Add it to the table above.
4. If a client reads it, extend the contract test in `tests/test_config.py`.

## Known issues

Tracked in [`../docs/tickets/`](../docs/tickets/):

- Rate limits and the token budget are per process and reset on restart.

