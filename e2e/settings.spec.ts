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

test("a week's target stands under the week on Today @phone", async ({ page }) => {
  await page.goto("/#/settings");
  const week = page.getByRole("region", { name: "Your week" });
  await week.getByLabel("Hours you want to work").fill("32");
  await week.getByRole("button", { name: "Save your week" }).click();
  await expect(week.getByText("Saved", { exact: true })).toBeVisible();
  await page.goto("/#/today");
  await expect(page.getByText(/^19:01 of your 32:00\. That leaves 12:59 for today and 2 more days\.$/)).toBeVisible();
});

test("everything can be taken out, then erased @phone", async ({ page }) => {
  await page.goto("/#/settings");
  const mine = page.getByRole("region", { name: "Your data", exact: true });
  const downloading = page.waitForEvent("download");
  await mine.getByRole("button", { name: "Save the zip" }).click();
  expect((await downloading).suggestedFilename()).toBe("Trackitari 2026-12-09.zip");
  await mine.getByRole("button", { name: "Erase everything" }).click();
  const dialog = page.getByRole("dialog", { name: "Erase everything?" });
  await dialog.getByLabel("Type “erase” to confirm").fill("erase");
  await dialog.getByRole("button", { name: "Erase everything" }).click();
  await expect(headline(page)).toContainText("Every hour becomes a block.");
});
