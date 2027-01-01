# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Job Assistant compares a job ad with a CV and returns a structured fit analysis, CV edits and cover letter drafts. It has three parts:

- `extension/`: Chrome MV3 side panel, vanilla JS
- `backend/`: FastAPI, Python 3.10+, managed with `uv`
- `web/`: a small web client, plain ES modules

## Deployed: this is live

This project is **publicly deployed** at <https://job.dzelog.com> (anyone, no login) from this server, built from this folder
(`~/apps`). State as of 2026-12-31. Setup, control script and troubleshooting:
`~/apps/server/README.md`.

- **Publish a change:** `~/apps/server/server.sh up`. It builds from the working folders of
  all apps, so uncommitted edits in any of them go live too. Ask the owner first.
- **Check:** `~/apps/server/server.sh status`
- **Do not run `docker compose` here directly:** it acts on the live containers without the
  server settings. Use `~/apps/server/server.sh dc job ...`.
- Port `127.0.0.1:8000` is taken by the live backend; use another port for a development server.
- Provider calls made through the live site cost money.
- The browser extension is not published. It talks to `https://job.dzelog.com`, not to a local server.


## Commands

```bash
# backend/
cp .env.example .env     # DEEPSEEK_API_KEY and TYPESAFE_API_KEY are both required
uv sync
uv run uvicorn job_assistant.main:app --reload --port 8000
uv run pytest -v --cov
uv run pytest tests/test_analyze.py::test_injection_is_rejected_with_400   # single test
uv run ruff check . && uv run ruff format --check .

# extension/
npm ci --omit=optional
npm run lint
npm test
npm run zip              # packaged build in dist/
npm run vendor           # refresh the pdf.js copy in lib/

# web/  (needs ALLOWED_ORIGINS=http://localhost:5173 in backend/.env)
npm ci
npm start
npm run types            # regenerate types/api.d.ts after an API schema change
npm run types:check && npm run typecheck && npm test
```

Backend tests need no keys or network: `tests/conftest.py` sets dummy keys, ignores `.env`, blocks connections and gives every `TestClient` a session token. `tests/test_injection_live.py` calls the real providers, costs money and is skipped unless `RUN_LIVE_INJECTION_TESTS=1`.

The extension has no bundler; load `extension/` through `chrome://extensions` → Load unpacked. CI is `.github/workflows/ci.yml`.

## Analysis request flow

1. `popup.js` parses the CV PDF in the browser (`cv.js`, `file-utils.js`, vendored pdf.js) and keeps the text in `chrome.storage.session`.
2. On Analyze, `chrome-utils.js` reads the active tab and `text-utils.js` extracts the ad using the site's entry in `adapters.js`.
3. `api.js` gets a session token from `POST /api/v1/session`, then POSTs `{ text, cvText }` to `/jobs/` on `https://job.dzelog.com` (`config.js`), after the user has agreed once (`consent.js`).
4. `api/v1/analyze.py` checks the token and builds `AnalysisService` (`services/analyzer.py`) through the `get_analysis_service` dependency.
5. The service checks input size and the token budget, then runs the TypeSafe injection guard (`clients/jev_client.py`) on the CV and the job ad. DeepSeek is not called unless both pass.
6. `ai_response` (`clients/deepseek_client.py`) extracts CV skills and job requirements, compares them, and rewrites the suggestions if TypeSafe judges them too vague.
7. The service validates the reply, checks each quoted piece of evidence against the CV and computes the score from the requirements.

Tailoring, cover letters, CV upload (`/api/v1/cv`) and fetching an ad by URL (`/api/v1/analyze-url`) follow the same route → service → client layering. The `/jobs` routes are also mounted at `/api/v1/jobs`; the unversioned paths are deprecated.

## Things to know

- **The guard fails closed:** `looks_like_injection` returns `True` for text to **reject** (probability above `INJECTION_THRESHOLD`). If TypeSafe gives no usable verdict, the request fails.
- **The extension refuses redirects**, so client paths must match the routes exactly, including the trailing slash in `/jobs/`. Tests on each side stub the other and won't catch a mismatch.
- **New endpoints that cost money** need the session token, rate limit, token budget, size limits and guard. Errors use `{"error": {"code", "message", "requestId"}}` (`errors.py`, `api/errors.py`).
- **Plans** (`services/plans.py`) are off unless `BILLING_ENABLED`. A new endpoint that costs model calls also needs `Depends(get_access)` and `with use(access, ...)`.
- **Never log CV text, job text, model output, URLs of fetched ads, tokens, license keys or install ids.** The privacy page promises this.
- **Changing what is sent or stored** means updating `extension/privacy.html` and the strings in `_locales/{en,hr,sr}`.
- **Layering:** `clients/` talks to external providers, `services/` orchestrates, `api/` handles HTTP, and `config.py` is the only place that reads the environment.
- **Settings and provider clients are built lazily**, so importing any module must work without API keys. Don't move them to module level.
- **Adding a setting** means updating the right settings class in `config.py`, `.env.example`, the table in `backend/README.md` and, for keys a client reads, `tests/test_config.py`.
- **The response shape** is defined in `schemas/schemas.py`, and its JSON schema is inserted into the prompts. The extension (rendering, saved jobs, CSV) and `web/` name fields themselves. Saved jobs from older versions must still render.
- **Supporting a new job site** means an entry in `extension/adapters.js` and a matching `host_permissions` line in `manifest.json`.
- **DeepSeek prompts are in Bosnian**, in `clients/prompts/`. The TypeSafe guard prompts are in English.
- **Rate limits, budgets, caches and uploaded CVs are in memory** and reset on restart.

## Backlog

`docs/tickets/` holds Jira-style tickets, indexed with their statuses in `docs/tickets/README.md`. `PARTIAL` tickets say what is still unverified or missing.
