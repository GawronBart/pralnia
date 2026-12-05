import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Local Supabase keys for test setup (adding testers, inspecting storage).
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// E2E tests run against the local dev server and the local Supabase stack
// (`npm run db:start`). Needs `npx playwright install chromium` once; the
// system Edge channel sometimes never finishes closing on Windows.
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3000",
    locale: "pl-PL",
    timezoneId: "Europe/Warsaw",
    trace: "retain-on-failure",
    // Polish already chosen, so /login does not ask for the language first
    // (tests/e2e/i18n.spec.ts covers the first visit).
    storageState: "tests/e2e/lang-pl.json",
  },
  projects: [
    {
      name: "mobile",
      use: { ...devices["Pixel 7"] },
    },
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000/login",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
