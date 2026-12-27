import { defineConfig } from "@playwright/test";
export default defineConfig({ timeout: 600000, expect: { timeout: 60000 }, reporter: "list" });
