// Copies the pdf.js build from node_modules into lib/ (see lib/README.md).
import { copyFile } from "node:fs/promises";

for (const file of ["pdf.mjs", "pdf.worker.mjs"]) {
  await copyFile(
    new URL(`node_modules/pdfjs-dist/build/${file}`, import.meta.url),
    new URL(`lib/${file}`, import.meta.url),
  );
}
