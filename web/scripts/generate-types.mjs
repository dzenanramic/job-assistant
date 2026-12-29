// Writes types/api.d.ts from the backend's OpenAPI schema. With --check, writes
// nothing and fails if the committed file is out of date. Needs no API keys.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import openapiTS, { astToString } from "openapi-typescript";

const backend = fileURLToPath(new URL("../../backend", import.meta.url));
const output = new URL("../types/api.d.ts", import.meta.url);

const schema = execFileSync(
  "uv",
  [
    "run",
    "--locked",
    "python",
    "-c",
    "import json; from job_assistant.main import app; print(json.dumps(app.openapi()))",
  ],
  { cwd: backend, encoding: "utf8", maxBuffer: 10 * 1024 * 1024 },
);

const types =
  "// Generated from the backend's OpenAPI schema. Do not edit; run `npm run types`.\n\n" +
  astToString(await openapiTS(JSON.parse(schema), { defaultNonNullable: false }));

if (!process.argv.includes("--check")) {
  writeFileSync(output, types);
} else if (readFileSync(output, "utf8") !== types) {
  console.error("types/api.d.ts is out of date. Run `npm run types`.");
  process.exitCode = 1;
}
