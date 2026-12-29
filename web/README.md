# Job Assistant — web client

A single page that works on a narrow (360 px) screen: paste a job ad, paste or upload a CV (PDF or
DOCX) and get the same analysis as the extension.

Instead of pasting the ad you can give its address: the backend reads the page and puts the ad's text
in the field, for you to check before Analyze. Sites that refuse automated access, LinkedIn among
them, are not read ([details](../backend/README.md#job-ad-from-an-address-post-apiv1analyze-url)).

## Run

1. Allow the page's origin in `backend/.env`, then (re)start the backend
   (see [the backend README](../backend/README.md)):

   ```bash
   ALLOWED_ORIGINS=http://localhost:5173
   ```

2. Serve the page (needs only Python 3):

   ```bash
   cd web
   python3 -m http.server 5173 --bind 127.0.0.1 --directory public   # or: npm start
   ```

3. Open <http://localhost:5173>. The origin must match exactly: `http://127.0.0.1:5173` is a
   different origin and would need its own entry. Each analysis is a paid provider call.

The backend address is `http://127.0.0.1:8000`. To change it, edit both the `api-url` meta tag and
`connect-src` in [`public/index.html`](public/index.html).

This setup is for one computer. To open the page from a phone you would have to expose the backend.
Its [session tokens](../backend/README.md#authentication) need no sign-up, so they do not keep
strangers out: they separate callers for limits. Put it behind HTTPS, set the provider spending
limits and read that section first.

## Access token

The page gets an anonymous token from `POST /api/v1/session` on the first request, renews it by
itself and keeps it in memory only, so a reload gets a new one. There is nothing to set up. An
uploaded CV can be used only with the token's session.

## Free plan and pass

If the server charges ([details](../backend/README.md#plans-and-payment)), the page shows how many
analyses are left, a link to buy a pass and a field for its key. The key is kept in memory only, so
it has to be entered again after a reload.

## Your CV

- Pasted text is sent to the backend when you press Analyze.
- A chosen file is sent to the backend at once. The backend extracts the text, checks it with
  TypeSafe and keeps the text in memory for at most 1 hour
  ([details](../backend/README.md#storage-and-privacy)). Analyze then sends only its `cv_id`.
  **Remove CV**, or choosing another file, deletes it. Closing or reloading the page does not; it
  expires on its own.
- The backend sends the CV and job ad to TypeSafe and DeepSeek.
- The page writes nothing to cookies or browser storage, and loads nothing from third parties.

## Why no framework

One form and one result view do not need React or a bundler. Plain HTML, CSS and ES modules run as
they are, have no runtime dependencies and allow a strict content security policy. Revisit this if
history (MOB-005) adds several views.

## Development

Node 20 or newer and `uv`; no API keys.

```bash
npm ci
npm run types       # regenerate types/api.d.ts from the backend's OpenAPI schema
npm run types:check # fail if it is out of date
npm run typecheck   # check the JavaScript against those types
npm test
```

The contract is defined once, in the backend's Pydantic models. `types/api.d.ts` is generated and
committed; run `npm run types` after changing a request or response. The files in `public/` use the
types through JSDoc, so there is nothing to compile.
