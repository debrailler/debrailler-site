import js from "@eslint/js";
import globals from "globals";

export default [
  {
    ignores: [
      "site/vendor/**",
      "site/app/generated/**",
      "tools/wasm/.build/**",
      "test-results/**",
      "playwright-report/**",
    ],
  },
  js.configs.recommended,
  {
    files: ["site/scripts/**/*.js", "site/app/**/*.js"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["site/app/sw.js", "site/app/**/*worker*.js"],
    languageOptions: { globals: { ...globals.worker, ...globals.serviceworker } },
  },
  {
    files: ["tests/**/*.{js,mjs}", "tools/**/*.{js,mjs}", "*.js", "*.mjs"],
    languageOptions: { globals: globals.node },
  },
  { rules: { "prefer-const": "error", "no-nested-ternary": "error" } },
];
