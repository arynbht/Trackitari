import { expect, headline, test } from "./helpers";

test("a part of a sent invoice is credited, and the client owes less @phone", async ({ page }) => {
  await page.goto("/#/money");
  await page.getByRole("link", { name: /^1040/ }).click();
  await page.getByRole("button", { name: "Credit this invoice" }).click();
  await page.getByLabel("How much").selectOption({ label: "Part of it" });
  await page.getByLabel("Amount to take off").fill("40");
  await page.getByLabel("What it is for").fill("One cake fewer");
  await page.getByRole("button", { name: "Make the credit" }).click();
  await expect(headline(page)).toContainText("taken off invoice 1040.");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save the PDF" }).click();
  expect((await downloading).suggestedFilename()).toBe("Credit 1042 Marsh Bakery.pdf");
  await page.getByRole("link", { name: "See invoice 1040" }).click();
  await page.getByRole("button", { name: "Mark it paid" }).click();
  await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("900");
});

test("a repeating bill that is due goes on a draft and waits on Today @phone", async ({ page }) => {
  await page.goto("/#/money/repeating");
  await page.getByRole("button", { name: "Add a repeating bill" }).click();
  await page.getByLabel("Client").selectOption({ label: "Fernwood School" });
  await page.getByLabel("What it is for").fill("Support");
  await page.getByLabel("Amount").fill("200");
  await page.getByLabel("How often").selectOption({ label: "Every week" });
  await page.getByLabel("Next bill on").fill("2026-12-09");
  await page.getByRole("button", { name: "Add repeating bill" }).click();
  await expect(page.getByText("Every week, next Dec 16")).toBeVisible();
  await page.goto("/#/today");
  await page.getByRole("link", { name: "Look at the draft" }).click();
  await expect(headline(page)).toContainText("$200 to Fernwood School,");
});

test("the pages of getting paid don't scroll sideways @phone", async ({ page }) => {
  for (const screen of ["today", "money", "money/repeating", "settings"]) {
    await page.goto(`/#/${screen}`);
    await expect(headline(page)).not.toBeEmpty();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, screen).toBeLessThanOrEqual(0);
  }
});
