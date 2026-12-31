import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3210);

/** Runs the built app on the sample workspace, so it needs no accounts. Run `pnpm build` first. */
export default defineConfig({
  testDir: "e2e",
  // One sample workspace, and every test starts it over, so tests take turns.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 820 } } },
    { name: "phone", use: { ...devices["Pixel 7"] }, grep: /@phone/ },
  ],
  webServer: {
    command: `pnpm start --port ${port}`,
    port,
    env: { TRACKITARI_DEMO: "1" },
    reuseExistingServer: !process.env.CI,
  },
});
