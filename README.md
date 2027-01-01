# Job Assistant

A Chrome side-panel extension that compares the job ad in your current tab with your CV and returns
a fit score, strengths, gaps and suggestions.

Upload your CV as a PDF, open a job posting and click **Analyze**. The CV is parsed in the browser;
its text and the job ad go to a FastAPI backend, which checks both for prompt injection with
TypeSafe and analyses them with DeepSeek. You can also save jobs, track their application status in
**My jobs** and export them to CSV.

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


## How it works

```mermaid
flowchart LR
    subgraph browser["Chrome extension"]
        pdf["CV PDF"] --> parse["pdf.js<br/>parses the CV in the browser"]
        page["Job page"] --> trim["Read and trim<br/>the job ad"]
    end
    subgraph backend["FastAPI backend"]
        limits["Rate, size and<br/>budget limits"] --> guard["Prompt-injection<br/>guard"]
        guard --> chain["Extract skills, compare,<br/>check suggestions"]
    end
    parse -- "CV text" --> limits
    trim -- "job text" --> limits
    guard <--> typesafe["TypeSafe"]
    chain <--> deepseek["DeepSeek"]
    chain <--> typesafe
    chain -- "analysis JSON" --> panel["Side panel"]
```

The guard runs on the backend, on both the CV and the job ad. If either is rejected, nothing is sent
to DeepSeek.

## Quick start

You need:

- Chrome 123 or newer
- [`uv`](https://docs.astral.sh/uv/) (Python 3.10 or newer), or Docker with Compose
- A [DeepSeek](https://platform.deepseek.com/) API key and a [TypeSafe](https://typesafe.ai/) API
  key. Analyses are paid calls on your accounts.

### 1. Start the backend

```bash
git clone <repository-url> job-assistant
cd job-assistant/backend
cp .env.example .env     # fill in DEEPSEEK_API_KEY and TYPESAFE_API_KEY
uv sync
uv run uvicorn job_assistant.main:app --reload --port 8000
```

The API is now on <http://127.0.0.1:8000>, with interactive docs at <http://127.0.0.1:8000/docs>.
To use Docker instead, see [Run with Docker](backend/README.md#run-with-docker).

### 2. Load the extension

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select the `extension/` folder. There is no build step.

### 3. Analyze a job

1. Open a job posting on a [supported site](#supported-sites).
2. Click the Job Assistant toolbar icon to open the side panel.
3. Choose your CV: a PDF with selectable text, at most 5 MB and 60,000 characters.
4. Click **Analyze**.

The first time, the panel asks you to agree before the CV is sent.

The extension calls `https://job.dzelog.com` and no other address, so a backend started as above is
not used by it. To use your own, change the address in `extension/config.js` and in
`host_permissions` and `connect-src` in `extension/manifest.json`, then reload the extension.

## Configuration

Settings are read from `backend/.env`. Only `DEEPSEEK_API_KEY` and `TYPESAFE_API_KEY` are required.
Every variable, with its default, is listed under
[Configuration in the backend README](backend/README.md#configuration).

## API

There is also a phone-friendly [web client](web/README.md) for pasted job ads.

Paid endpoints need `Authorization: Bearer <token>`, with a token from `POST /api/v1/session`; the
extension and web client do this by themselves ([details](backend/README.md#authentication)).
There is nothing to configure in the extension. After updating the backend, reload the extension
in `chrome://extensions`: versions before 1.2.0 send no token and get `401`.

The analysis endpoint is `POST /api/v1/jobs/` (`POST /jobs/`, used by the extension, is a
deprecated alias):

```json
{ "text": "job posting text", "cv_text": "CV as plain text" }
```

```json
{
  "score": 88,
  "strengths": ["Python", "FastAPI"],
  "gaps": ["No Kubernetes experience"],
  "suggestions": ["Add measurable outcomes to your last role"],
  "flags": []
}
```

`GET /health` reports whether the server is up and the provider keys are set. With the server
running, <http://127.0.0.1:8000/docs> shows the endpoints with descriptions, examples and error
responses, and can send requests; a `POST /jobs/` sent from there is a paid analysis.

Errors have the form `{ "error": { "code", "message", "requestId" } }`. The status codes, limits and
rate limits are in the [backend README](backend/README.md#api).

## Supported sites

| Site       | Pages                                                |
| ---------- | ---------------------------------------------------- |
| LinkedIn   | `https://www.linkedin.com/jobs/...`                  |
| Dzobs      | `https://dzobs.com/posao/...` (with or without `www`)    |
| HelloWorld | `https://helloworld.rs/posao/...` (with or without `www`) |

Other pages are not supported: Analyze shows a message and sends nothing. The job text is cut out of
the page using site-specific markers, so a layout change on a site can make the result less accurate
(the panel warns) or stop the extraction.

## Development and testing

No API keys are needed to run the tests.

```bash
cd backend
uv run pytest -v --cov
uv run ruff check .
uv run ruff format --check .
```

```bash
cd extension              # Node 24
npm ci --omit=optional
npm run lint
npm test
```

[The CI workflow](.github/workflows/ci.yml) runs these on every push and pull request. Packaging and
versioning are described in the [extension README](extension/README.md).

## Security and privacy

What is in place:

- The CV and the job ad are checked for prompt injection before any DeepSeek call, and the guard
  fails closed. Untrusted text is never put into a system prompt.
- Request bodies and text fields have size limits.
- Paid endpoints need an anonymous, signed, expiring session token, which clients get by
  themselves. Requests and daily DeepSeek tokens are limited per session and for the whole server,
  with per-IP limits as a backstop. An uploaded CV is readable only by its session.
- Model output is rendered as text, not HTML, and the extension has a content security policy.
- The extension requires `https` for a remote server and does not follow redirects.
- No web origin is allowed by CORS by default.
- The backend does not log CV text, job text, model output or keys.

What is **not**:

- **No accounts.** Anyone who can reach the server can get a token and spend your API credit, up
  to the limits and the daily budget. Keep it on `127.0.0.1` unless you accept that
  ([why](backend/README.md#authentication)).
- Prompt-injection protection reduces the risk; it does not remove it. The threshold has not been
  calibrated against a set of attack payloads.
- Rate limits and the token budget are held in memory, per process, and reset on restart.
- Contact details are not removed from the CV before it is sent to TypeSafe and DeepSeek.
- Saved jobs are stored unencrypted in your browser profile.
- The backend has no persistent storage.

[The privacy page](extension/privacy.html) lists what is read,
sent and stored.

## Roadmap

Work is tracked in [`docs/tickets/`](docs/tickets/README.md), where the index lists each ticket's
status. Per-user history (MOB-005) is not started. The web client and backend are deployed
(see above); publishing the extension (ARCH-003) is not done.