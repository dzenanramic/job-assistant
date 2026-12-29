# Vendored pdf.js

| File             | Source                                       |
| ---------------- | -------------------------------------------- |
| `pdf.mjs`        | `pdfjs-dist@4.4.168`, `build/pdf.mjs`        |
| `pdf.worker.mjs` | `pdfjs-dist@4.4.168`, `build/pdf.worker.mjs` |

Unmodified copies, licensed Apache-2.0 (notice in each file header). They are
committed so that `extension/` loads unpacked without an install step. Do not
edit them.

## Updating

From `extension/`:

1. `npm install --save-dev --save-exact --omit=optional pdfjs-dist@<version>`
2. `npm run vendor`
3. Change the version in the table above.
4. Raise `minimum_chrome_version` in `manifest.json` if the new release needs a
   newer Chrome. 4.4.168 needs 119 (`Promise.withResolvers`).
5. `npm test` (checks the copies match the package), then load the extension and
   choose a PDF, because the tests do not run pdf.js.
