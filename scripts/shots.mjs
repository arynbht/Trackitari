// Pictures of each screen of the sample, for a person to look at.
//   node scripts/shots.mjs <folder> [screen ...]        e.g. node scripts/shots.mjs shots today clients
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { preview, build } from "vite";

const [folder = process.env.OPERATARI_SHOTS_DIR ?? "shots", ...asked] = process.argv.slice(2);
const screens = asked.length
  ? asked
  : [
      "today",
      "time",
      "time/month",
      "time/log",
      "clients",
      "money",
      "settings",
      "settings/tools",
      "settings/backups",
      "?first",
    ];
const sizes = { laptop: { width: 1366, height: 820 }, phone: { width: 390, height: 844 } };

mkdirSync(folder, { recursive: true });
await build({ logLevel: "error" });
const server = await preview({ preview: { port: 0 }, logLevel: "error" });
const address = server.resolvedUrls.local[0];
const browser = await chromium.launch();
await Promise.all(
  Object.entries(sizes).map(async ([size, viewport]) => {
    const page = await browser.newPage({
      viewport,
      deviceScaleFactor: Number(process.env.SCALE ?? 1),
      reducedMotion: "reduce",
    });
    for (const screen of screens) {
      await page.goto(screen.startsWith("?") ? `${address}${screen}` : `${address}#/${screen}`);
      await page.waitForFunction(() => document.querySelector("h1")?.textContent?.trim());
      await page.screenshot({ path: join(folder, `${screen.replaceAll(/[/?]/g, "-")}-${size}.png`), fullPage: true });
    }
  }),
);
await browser.close();
await server.close();
