import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4174/";

export default defineConfig({
  testDir: "./tests/browser",
  snapshotPathTemplate: "{testDir}/screenshots/{arg}{ext}",
  use: {
    baseURL,
    viewport: { width: 1280, height: 900 },
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  webServer: {
    command: "python3 -m http.server 4174 --bind 127.0.0.1 --directory site",
    url: baseURL,
    stderr: "ignore",
  },
});
