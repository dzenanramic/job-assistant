# Job Assistant — Backlog

Jira-style tickets for the **Job Assistant**: a Chrome extension plus a FastAPI backend that
compares a job ad against a CV using an LLM (DeepSeek) and returns a fit analysis.

## What exists today

As of 2026-12-29, in the working tree (not committed).

| Part | Tech | State |
|------|------|-------|
| `extension/` | Chrome MV3, vanilla JS, pdf.js | Side panel for LinkedIn, dzobs and HelloWorld: CV upload, analysis by requirement, saved jobs, CV edits, cover letter, preferences, server settings, `en`/`hr`/`sr` interface |
| `backend/` | FastAPI, Pydantic, OpenAI SDK, TypeSafe | Analysis, CV edits, cover letter, CV upload, job ad from a URL, session tokens, rate limits and budgets, `/health`, `/stats` |
| `web/` | Plain HTML/CSS/JS | Narrow-screen client: paste or fetch an ad, paste or upload a CV |
| Tooling | pytest, `node --test`, ruff, ESLint, Docker Compose | Tests pass locally; the GitHub workflow has never run |

Not verified: an analysis with the real providers, the live job sites, and the docked side panel.

**Current flow** (extension)

1. The user picks a CV PDF. pdf.js parses it in the browser; the text is kept in
   `chrome.storage.session`.
2. On Analyze, the site's adapter reads and trims the job ad in the active tab.
3. The extension gets a session token if it has none and calls `POST /jobs/`.
4. The backend applies rate, size and budget limits, and TypeSafe checks the CV and job ad for
   prompt injection.
5. DeepSeek lists the CV's skills and the job's requirements, then compares them; TypeSafe checks
   that the suggestions are specific, and DeepSeek rewrites them if not.
6. The code checks the CV quotes and computes the score.
7. The panel shows the score, requirements, strengths, gaps, suggestions and flags, and any
   conflicts with the user's preferences.

## Status legend

| Status | Meaning |
|--------|---------|
| `DONE` | Implemented and verifiable in the current code |
| `PARTIAL` | Some acceptance criteria met, the rest not |
| `PLANNED` | No code exists yet — scope and acceptance criteria only |

## Ticket index

Work top to bottom. **P0 blocks the demo** — if a reviewer runs the project and one of these
fires, everything else stops mattering.

| ID | Title | Priority | Status |
|----|-------|----------|--------|
| [BE-001](BE/BE-001.md) | Fix import paths so the app actually boots | P0 | `PARTIAL` |
| [BE-002](BE/BE-002.md) | Never crash on bad model output; return a clean error contract | P0 | `DONE` |
| [BE-003](BE/BE-003.md) | Remove debug `print()` calls; add structured logging | P0 | `DONE` |
| [BE-004](BE/BE-004.md) | Request validation and size limits | P1 | `DONE` |
| [BE-005](BE/BE-005.md) | Rate limiting and a daily spend cap | P1 | `DONE` |
| [BE-006](BE/BE-006.md) | Lock down CORS | P1 | `PARTIAL` |
| [BE-007](BE/BE-007.md) | Config and secrets hygiene | P1 | `DONE` |
| [BE-008](BE/BE-008.md) | Make the injection guard correct and resilient | P1 | `PARTIAL` |
| [BE-009](BE/BE-009.md) | Single source of truth for response models | P2 | `DONE` |
| [BE-010](BE/BE-010.md) | Request correlation and token/cost tracking | P2 | `DONE` |
| [BE-011](BE/BE-011.md) | API documentation and a health endpoint | P2 | `DONE` |
| [BE-012](BE/BE-012.md) | Return the app from `create_app()` so the backend starts | P0 | `DONE` |
| [BE-013](BE/BE-013.md) | Reduce analysis latency and bound every provider call | P2 | `PARTIAL` |
| [EXT-001](EXT/EXT-001.md) | Handle unsupported, empty, and oversized CV files | P1 | `DONE` |
| [EXT-002](EXT/EXT-002.md) | Stop injecting model text with `innerHTML` | P1 | `DONE` |
| [EXT-003](EXT/EXT-003.md) | Detect API failures instead of rendering `undefined` | P1 | `DONE` |
| [EXT-004](EXT/EXT-004.md) | Warn when the page is not a supported job site | P1 | `DONE` |
| [EXT-005](EXT/EXT-005.md) | Make the backend URL configurable | P2 | `PARTIAL` |
| [EXT-006](EXT/EXT-006.md) | Re-analyze without re-uploading the CV | P2 | `DONE` |
| [EXT-007](EXT/EXT-007.md) | Remove dead dependencies and add a build step | P2 | `DONE` |
| [EXT-008](EXT/EXT-008.md) | Site adapter registry with a generic fallback | P3 | `PARTIAL` |
| [EXT-009](EXT/EXT-009.md) | Stop logging CV data and tell users where it goes | P1 | `DONE` |
| [QA-001](QA/QA-001.md) | Backend test suite | P1 | `DONE` |
| [QA-002](QA/QA-002.md) | CI pipeline on every push | P1 | `PARTIAL` |
| [QA-003](QA/QA-003.md) | Prompt-injection regression suite | P2 | `PARTIAL` |
| [QA-004](QA/QA-004.md) | Extension tests | P3 | `PARTIAL` |
| [QA-005](QA/QA-005.md) | Repair the failing backend tests and isolate them from real keys | P0 | `DONE` |
| [DOC-001](DOC/DOC-001.md) | Rewrite the READMEs to match reality | P0 | `PARTIAL` |
| [DOC-002](DOC/DOC-002.md) | Bring ticket statuses in line with the code | P1 | `DONE` |
| [ARCH-001](ARCH/ARCH-001.md) | Restructure the backend package | P1 | `DONE` |
| [ARCH-002](ARCH/ARCH-002.md) | Docker Compose for one-command startup | P2 | `PARTIAL` |
| [ARCH-003](ARCH/ARCH-003.md) | Deploy the backend and publish the extension | P3 | `PLANNED` |
| [MOB-001](MOB/MOB-001.md) | Web client foundation and shared contract | P2 | `DONE` |
| [MOB-002](MOB/MOB-002.md) | CV upload and parsing on the backend | P2 | `PARTIAL` |
| [MOB-003](MOB/MOB-003.md) | Analyze from a pasted job URL | P3 | `PARTIAL` |
| [MOB-004](MOB/MOB-004.md) | Auth for public clients | P3 | `DONE` |
| [MOB-005](MOB/MOB-005.md) | Analysis history | P3 | `PLANNED` |
| [JOB-001](JOB/JOB-001.md) | Show the match requirement by requirement, with CV evidence | P2 | `PARTIAL` |
| [JOB-002](JOB/JOB-002.md) | Save jobs and track applications in the side panel | P2 | `DONE` |
| [JOB-003](JOB/JOB-003.md) | Suggest CV edits tailored to the job | P2 | `DONE` |
| [JOB-004](JOB/JOB-004.md) | Draft a cover letter from the CV and job ad | P3 | `PARTIAL` |
| [JOB-005](JOB/JOB-005.md) | Keep the side panel in step with the job on screen | P2 | `DONE` |
| [JOB-006](JOB/JOB-006.md) | Let users choose the analysis language | P2 | `PARTIAL` |
| [JOB-007](JOB/JOB-007.md) | Check jobs against the user's preferences and deal-breakers | P3 | `DONE` |

**Totals: 44 tickets — 26 done, 16 partial, 2 planned.** Audited against the code
on 2026-12-29 ([DOC-002](DOC/DOC-002.md)).

## Suggested order

1. **Commit, then check for real:** push and watch CI (QA-002, QA-004); run analyses with the real
   providers (DOC-001, JOB-001, JOB-004, JOB-006, MOB-003); run the live injection suite (QA-003,
   BE-008); record latency (BE-013); try the extension by hand in Chrome (BE-006, EXT-005).
2. **Finish the code gaps:** ARCH-002 (`Makefile`), MOB-002 (extension upload), EXT-008 (generic
   adapter), BE-001 (imports), DOC-001 (screenshot, licence, stale README lines).
3. **Later:** ARCH-003 (needs a hosting account) and MOB-005 (waits for a verified end-to-end run and
   a storage and privacy decision).

## Priorities

| Priority | Meaning |
|----------|---------|
| **P0** | The project is broken or misleading without it. Do first. |
| **P1** | Correctness or safety problem a reviewer will find. |
| **P2** | Makes it look like a real product. |
| **P3** | Nice to have; do after the rest. |

## Ticket template

Each ticket has: Type, Epic, Affects, Priority, Status, Summary, Current behaviour, Why it matters,
Proposed scope, Acceptance criteria, and Notes. Tickets describe **target state**, not current
state — the Status field is what tells you whether the code exists.
