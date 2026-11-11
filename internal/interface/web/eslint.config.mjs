// ESLint for the browser's JavaScript (static/) and its tests: the
// recommended rules, which catch the mistakes Go's compiler would (names
// never defined, variables never used, unreachable code, duplicate keys).
import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["static/vendor/**", "e2e/node_modules/**", "e2e/test-results/**", "node_modules/**"] },
  js.configs.recommended,
  {
    files: ["static/**/*.js"],
    languageOptions: { ecmaVersion: 2023, sourceType: "module", globals: { ...globals.browser } },
  },
  {
    files: ["*.mjs", "e2e/*.mjs"],
    languageOptions: { ecmaVersion: 2023, sourceType: "module", globals: { ...globals.node, ...globals.browser } },
  },
  {
    rules: {
      // An unused catch binding or a leading underscore says "not needed".
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", caughtErrors: "none" }],
    },
  },
];
