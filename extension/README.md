# Job Assistant extension

Load this folder through `chrome://extensions` → Load unpacked. No install or
build step is needed for that.

## Development

Run from `extension/` with Node 24:

| Command                  | Does                                                   |
| ------------------------ | ------------------------------------------------------ |
| `npm ci --omit=optional` | Installs `jsdom` and `pdfjs-dist` (for `lib/`)         |
| `npm run lint`           | ESLint with `../.github/eslint.config.mjs`             |
| `npm test`               | `node --test`                                          |
| `npm run vendor`         | Refreshes `lib/` (see [lib/README.md](lib/README.md))  |
| `npm run zip`            | Writes `../dist/job-assistant-<version>.zip`           |

`npm run zip` needs the `zip` command. Set `JOB_ASSISTANT_API_URL` to package
another default server; `node build.mjs <new folder>` does the same unzipped.

## Access token

The extension gets an anonymous token from the server before the first request, keeps it in
`chrome.storage.session` with the server's address and renews it by itself (`api.js`). There is
nothing to set up. It needs a server with `/api/v1/session`
([details](../backend/README.md#authentication)).

## Versioning

`version` in `manifest.json` and `package.json` must match. Bump it in any
change that will be packaged and handed out:

- patch: fixes only
- minor: new features
- major: new required permissions, or saved data that older versions cannot read

## Language

Two separate things:

- **Interface text** is in `_locales/<locale>/messages.json` (`en`, the default,
  `hr` and `sr`) and follows the browser's language. Chrome has no Bosnian locale.
  Code reads it with `t()` from `i18n.js`; HTML uses `data-i18n="key"`, filled in by
  `localize.js`. A new message goes into every locale.
- **Result language** is chosen in the panel (`language.js`) and sent to the
  backend. Keep its list in step with `Language` in the backend's `schemas.py`.

## Job preferences

The panel's "Your preferences" form (`preferences-view.js`) is stored in
`chrome.storage.local` and never sent. When anything is set, Analyze sends
`job_facts: true`, and `preferences.js` compares the facts that come back with
the preferences. The comparison is made when a result is shown, so changing a
preference needs no new analysis, and it never touches the score.
