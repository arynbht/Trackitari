import type { Page } from "@playwright/test";
import { expect, headline, test } from "./helpers";

test("an expense with its receipt goes on the client's invoice, and can't change after that", async ({ page }) => {
  await page.goto("/#/money");
  await page.getByRole("navigation", { name: "Money" }).getByRole("link", { name: "Expenses" }).click();
  await expect(headline(page)).toContainText("spent in 2026.");
  await page.getByRole("button", { name: "Add an expense" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Amount").fill("45");
  await dialog.getByLabel("What it was for").fill("Train to the office");
  await dialog.getByLabel("Who it was for").selectOption("Marsh Bakery");
  await dialog.getByLabel("Add on top, percent").fill("10");
  await dialog.getByLabel("Receipt").setInputFiles("src/sample/receipt.png");
  await dialog.getByRole("button", { name: "Add expense" }).click();

  const row = page.getByRole("listitem").filter({ hasText: "Train to the office" });
  await expect(row).toContainText("Charged $49.50");
  await row.getByRole("button", { name: "Open receipt.png" }).click();
  const picture = page.getByRole("img", { name: "receipt.png" });
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(100);
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByRole("navigation", { name: "Money" }).getByRole("link", { name: "Invoices" }).click();
  const ready = page.getByRole("listitem").filter({ hasText: "1 expense, $49.50" });
  await ready.getByRole("button", { name: "Draft invoice" }).click();
  await expect(headline(page)).toContainText("$49.50");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save the PDF" }).click();
  await downloading;

  await page.goto("/#/money/expenses");
  await expect(row.getByRole("link", { name: "On 1042" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Train to the office", exact: true })).toHaveCount(0);
});

/** A long picture of a receipt with nothing behind it, and enough noise in the middle to make the file large. */
const longReceipt = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 7000;
    const context = canvas.getContext("2d")!;
    const noise = context.createImageData(800, 1200);
    for (let at = 0; at < noise.data.length; at++) noise.data[at] = at % 4 === 3 ? 255 : Math.random() * 256;
    context.putImageData(noise, 100, 4000);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });

test("a long receipt stays wide enough to read, and white where nothing was", async ({ page }) => {
  await page.goto("/#/money/expenses");
  await page.getByRole("button", { name: "Add an expense" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Amount").fill("45");
  await dialog.getByLabel("What it was for").fill("Groceries for the office");
  const buffer = Buffer.from(await longReceipt(page), "base64");
  await dialog.getByLabel("Receipt").setInputFiles({ name: "long.png", mimeType: "image/png", buffer });
  await dialog.getByRole("button", { name: "Add expense" }).click();
  const row = page.getByRole("listitem").filter({ hasText: "Groceries for the office" });
  await row.getByRole("button", { name: "Open long.jpg" }).click();
  const picture = page.getByRole("img", { name: "long.jpg" });
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(1000);
  const corner = await picture.evaluate((img: HTMLImageElement) => {
    const context = document.createElement("canvas").getContext("2d")!;
    context.drawImage(img, 0, 0);
    return [...context.getImageData(5, 5, 1, 1).data];
  });
  expect(corner).toEqual([255, 255, 255, 255]);
});
