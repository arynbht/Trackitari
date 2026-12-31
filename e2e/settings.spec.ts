import { expect, headline, test } from "./helpers";

test("the look someone picks stays on this computer @phone", async ({ page }) => {
  await page.goto("/#/settings");
  const paper = () => page.evaluate(() => getComputedStyle(document.querySelector("section")!).backgroundColor);
  await expect(page.getByLabel("Light or dark")).toBeVisible();
  const light = await paper();
  await page.getByLabel("Light or dark").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-look", "dark");
  expect(await paper()).not.toBe(light);
  await page.reload();
  await expect(page.getByLabel("Light or dark")).toHaveValue("dark");
  await page.getByLabel("Light or dark").selectOption("device");
  await expect(page.locator("html")).toHaveAttribute("data-look", "device");
  await expect.poll(paper).toBe(light);
});

test("time is rounded the way the person says, from then on", async ({ page }) => {
  await page.goto("/#/settings");
  await page.getByLabel("Round what is charged").selectOption("15");
  await page.getByRole("button", { name: "Save what you charge" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.goto("/#/today");
  await page.keyboard.press("Control+k");
  await page.getByLabel("What to find or add").fill("50m Northline");
  await expect(page.getByRole("option", { name: /^Add 0:50 to Northline/ })).toBeVisible();
  await page.keyboard.press("Enter");
  // An hour at $95, and the timer that is running now counts for 1:30.
  await expect(headline(page)).toContainText("$582.50 earned today");
});

test("a business's own name is on every page", async ({ page }) => {
  await page.goto("/#/settings");
  await page.getByLabel("Business name").fill("Calder and Daughter");
  await page.getByRole("button", { name: "Save business" }).click();
  await expect(page.getByRole("contentinfo")).toContainText("Calder and Daughter");
});
