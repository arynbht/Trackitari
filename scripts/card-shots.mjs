// Saves a picture of every page of the sample workspace, at desktop and phone size, into the
// folder named by OPERATARI_SHOTS_DIR. The runner shows them to the reviewer of a card.
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdirSync } from "node:fs";

const out = process.env.OPERATARI_SHOTS_DIR;
if (!out) throw new Error("Set OPERATARI_SHOTS_DIR to the folder for the pictures.");
mkdirSync(out, { recursive: true });

const freePort = () =>
  new Promise((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

const port = await freePort();
const base = `http://localhost:${port}`;
const app = spawn("pnpm", ["exec", "next", "dev", "--port", String(port)], {
  env: { ...process.env, TRACKITARI_DEMO: "1" },
  detached: true,
  stdio: "ignore",
});
const browser = await chromium.launch();
try {
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(`${base}/icon.svg`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const pages = ["today", "time", "clients", "money", "reports", "settings", "team", "automations", "import"];
  for (const [size, viewport] of [
    ["desktop", { width: 1366, height: 820 }],
    ["phone", { width: 390, height: 844 }],
  ]) {
    const page = await browser.newPage({ viewport });
    for (const name of pages) {
      await page.goto(`${base}/${name}`, { waitUntil: "networkidle" });
      await page.screenshot({ path: `${out}/${name}-${size}.png`, fullPage: size === "phone" });
    }
    const client = await page.goto(`${base}/clients`).then(() => page.locator('a[href^="/clients/"]').first());
    if (await client.count()) {
      await client.click();
      await page.waitForURL(/\/clients\/.+/, { timeout: 15_000 }).catch(() => {});
      await page.waitForLoadState("networkidle");
      await page.screenshot({ path: `${out}/client-${size}.png`, fullPage: size === "phone" });
    }
    await page.close();
  }
} finally {
  await browser.close();
  process.kill(-app.pid);
}
