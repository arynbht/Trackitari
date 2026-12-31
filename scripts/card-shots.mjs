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

const app = spawn("pnpm", ["exec", "next", "dev", "--port", String(await freePort())], {
  env: { ...process.env, TRACKITARI_DEMO: "1" },
  detached: true,
});
let said = "";
app.stdout.on("data", (chunk) => (said += chunk));

/** The app's address. Next runs once per folder, and names the one already running if there is one. */
async function address() {
  for (let i = 0; i < 80; i++) {
    const base = said.match(/http:\/\/localhost:\d+/g)?.at(-1);
    if (
      base &&
      (await fetch(`${base}/icon.svg`).then(
        (r) => r.ok,
        () => false,
      ))
    )
      return base;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`The app did not start:\n${said}`);
}

let browser;
try {
  const base = await address();
  browser = await chromium.launch();
  const pages = ["today", "time", "clients", "money", "reports", "settings", "team", "automations", "import"].concat([
    "connections",
    "money/close",
    "money/estimates",
    "money/repeating",
    "money/expenses",
  ]);
  // One example of each page that needs an id: the list it is opened from, and the first link to follow there.
  const examples = [
    ["client", "clients", 'a[href^="/clients/"]'],
    ["invoice", "money", 'li a[href^="/money/"]:not([href$="/close"])'],
    ["estimate", "money/estimates", 'a[href^="/money/estimates/"]'],
  ];
  for (const [size, viewport] of [
    ["desktop", { width: 1366, height: 820 }],
    ["phone", { width: 390, height: 844 }],
  ]) {
    const page = await browser.newPage({ viewport });
    for (const name of pages) {
      await page.goto(`${base}/${name}`, { waitUntil: "networkidle" });
      await page.screenshot({ path: `${out}/${name.replace("/", "-")}-${size}.png`, fullPage: size === "phone" });
    }
    for (const [name, list, link] of examples) {
      await page.goto(`${base}/${list}`);
      const href = await page.locator(link).first().getAttribute("href", { timeout: 15_000 });
      await page.goto(`${base}${href}`, { waitUntil: "networkidle" });
      await page.screenshot({ path: `${out}/${name}-${size}.png`, fullPage: size === "phone" });
    }
    await page.close();
  }
} finally {
  await browser?.close();
  if (app.exitCode === null) process.kill(-app.pid);
}
