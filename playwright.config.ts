import { defineConfig, devices } from "@playwright/test";

// Each checkout has its own port, so two of them never test each other's build.
const port = 5300 + [...import.meta.dirname].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 997, 7);

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: 2,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${port}` },
  projects: [
    { name: "laptop", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 820 } } },
    { name: "phone", use: { ...devices["Pixel 7"] }, grep: /@phone/ },
  ],
  webServer: { command: `pnpm exec vite build && pnpm preview --strictPort --port ${port}`, port },
});
