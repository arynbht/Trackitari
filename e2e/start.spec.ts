import { expect, headline, test } from "./helpers";

test("someone new says who they are and lands on their first day @phone", async ({ page }) => {
  await page.goto("/?first");
  await expect(headline(page)).toContainText("Say what an hour costs.");
  await page.getByLabel("Your name or business").fill("Calder and Daughter");
  await page.getByLabel("Usual rate an hour").fill("110");
  await expect(headline(page)).toContainText("Yours start at $110.");
  await page.getByLabel("Name", { exact: true }).fill("Brightside Bakery");
  await page.getByRole("radio", { name: "Mint" }).check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Start my day" }).click();
  await expect(page).toHaveURL(/#\/today$/);
  await expect(headline(page)).toBeInViewport();
  await expect(page.getByRole("contentinfo")).toContainText("Calder and Daughter");
});

test("nothing has to be filled in to start", async ({ page }) => {
  await page.goto("/?first");
  await page.getByRole("button", { name: "Start my day" }).click();
  await expect(page).toHaveURL(/#\/today$/);
});
