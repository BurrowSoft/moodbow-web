import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

// Throwaway, never merged: the journeys job runs only the one-off help card check (e2e/journey/helpcard-check.spec.ts), one test at a time.
export default defineConfig({
  ...base,
  testDir: "./e2e/journey",
  testMatch: "helpcard-check.spec.ts",
  testIgnore: undefined,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"], locale: "en-US" } }],
  // The server needs only the public staging values; the admin key stays in
  // the test process (webServer.env merges over process.env).
  webServer: base.webServer && !Array.isArray(base.webServer) ? { ...base.webServer, env: { SUPABASE_STAGING_SECRET_KEY: "" } } : base.webServer,
});
