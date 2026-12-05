import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

// Screenshots of every screen at phone width (375 px) for GUI before/after
// comparisons: `npm run gui:screenshots` (needs the same local setup as the
// e2e tests: Supabase running and .env.local).
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

export default defineConfig({
  testDir: __dirname,
  workers: 1,
  reporter: [["list"]],
  timeout: 180_000,
  use: {
    baseURL: "http://localhost:3000",
    locale: "pl-PL",
    timezoneId: "Europe/Warsaw",
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000/login",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
