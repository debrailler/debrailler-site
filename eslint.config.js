import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["site/vendor/**", "test-results/**", "playwright-report/**"] },
  js.configs.recommended,
  {
    files: ["site/scripts/**/*.js"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["tests/**/*.js", "*.js", "*.mjs"],
    languageOptions: { globals: globals.node },
  },
  { rules: { "prefer-const": "error", "no-nested-ternary": "error" } },
];
