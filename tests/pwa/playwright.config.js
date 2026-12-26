import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.js",
  timeout: 600_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: "line",
  use: { screenshot: "off", video: "off", trace: "off" },
});
