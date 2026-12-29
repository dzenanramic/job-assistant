// Run from extension/. No imports, so `npx eslint` works without ESLint in package.json.
const readonly = (names) =>
  Object.fromEntries(names.map((name) => [name, "readonly"]));

export default [
  { ignores: ["lib/**", "node_modules/**"] },
  {
    files: ["**/*.js", "**/*.mjs"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: readonly([
        "AbortController",
        "Blob",
        "console",
        "crypto",
        "navigator",
        "Response",
        "setTimeout",
        "clearTimeout",
        "structuredClone",
        "TextEncoder",
        "URL",
      ]),
    },
    rules: {
      "constructor-super": "error",
      "no-const-assign": "error",
      "no-dupe-args": "error",
      "no-dupe-class-members": "error",
      "no-dupe-keys": "error",
      "no-duplicate-case": "error",
      "no-empty": "error",
      "no-func-assign": "error",
      "no-import-assign": "error",
      "no-redeclare": "error",
      "no-self-assign": "error",
      "no-undef": "error",
      "no-unreachable": "error",
      "no-unsafe-negation": "error",
      "no-unused-vars": "error",
      "use-isnan": "error",
      "valid-typeof": "error",
    },
  },
  {
    files: ["*.js"],
    languageOptions: {
      globals: readonly(["chrome", "document", "window", "fetch"]),
    },
  },
];
