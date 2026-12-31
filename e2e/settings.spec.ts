import { expect, test } from "@playwright/test";

test("the look someone picks stays on this device @phone", async ({ page }) => {
  await page.goto("/settings");
  const paper = () => page.evaluate(() => getComputedStyle(document.querySelector("section")!).backgroundColor);
  const light = await paper();
  await page.getByLabel("Light or dark").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-look", "dark");
  expect(await paper()).not.toBe(light);
  await page.reload();
  await expect(page.getByLabel("Light or dark")).toHaveValue("dark");
  await page.getByLabel("Light or dark").selectOption("device");
  await expect(page.locator("html")).not.toHaveAttribute("data-look", /./);
});

test("time is rounded the way the business says, from then on", async ({ page }) => {
  await page.goto("/settings");
  await page.getByLabel("Round what is charged").selectOption("15");
  await page.getByRole("button", { name: "Save time and travel" }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  await page.goto("/today?day=2026-12-08");
  await page.keyboard.press("Control+k");
  await page.getByLabel("What to find or add").fill("50m Northline");
  await expect(page.getByRole("option", { name: /^Add 0:50 to Northline/ })).toBeVisible();
});
