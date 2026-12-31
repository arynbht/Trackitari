import { readFile } from "node:fs/promises";
import { expect, headline, test } from "./helpers";

test("the time log narrows, keeps the choice as a view, and changes many at once", async ({ page }) => {
  await page.goto("/#/time/log");
  await expect(headline(page)).toContainText("since November 30");
  await page.getByLabel("Client", { exact: true }).selectOption({ label: "Northline Freight" });
  await expect(page).toHaveURL(/client=/);
  await page.getByRole("button", { name: "Save this view" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Northline hours");
  await page.getByRole("button", { name: "Save view" }).click();
  await expect(page.getByRole("link", { name: "Northline hours" })).toHaveAttribute("aria-current", "page");

  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download" }).click(),
  ]);
  expect(file.suggestedFilename()).toBe("time-2026-12-09.csv");
  const text = await readFile(await file.path(), "utf8");
  expect(text).toContain("Northline Freight");
  expect(text).not.toContain("Harbor Dental");

  await page.getByRole("checkbox", { name: "Choose all that are shown" }).check();
  await page.getByRole("button", { name: "Make not billable" }).click();
  await page.goto("/#/clients");
  await expect(headline(page)).not.toContainText("$4,135.83");
});

test("an address that makes no sense still shows the log @phone", async ({ page }) => {
  await page.goto("/#/time/log?client=x&project=1&task=&from=soon&to=2026-99-99&days=never&part=-4&find=%00");
  await expect(headline(page)).toContainText("since November 30");
});

test("days are chosen by dragging across the weeks @phone", async ({ page }) => {
  await page.goto("/#/time/log");
  const edge = page.getByRole("slider", { name: "First day shown" });
  await expect(edge).toBeVisible();
  const box = await edge.boundingBox();
  if (!box) throw new Error("The edge isn't on the page.");
  await page.mouse.move(box.x + box.width / 2, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x - 60, box.y + 40, { steps: 6 });
  await page.mouse.up();
  await expect(page).toHaveURL(/from=2026-/);
  await edge.press("PageDown");
  await edge.press("PageDown");
  await expect(headline(page)).not.toContainText("November 30");
  await expect(edge).toBeFocused();
});

test("hours are typed into the week", async ({ page }) => {
  await page.goto("/#/time");
  await page.getByRole("button", { name: "Calloway Architects, New website, Tuesday, add time" }).focus();
  await page.keyboard.type("1.5");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Calloway Architects, New website, Tuesday, 1:30" })).toBeVisible();
});

test("the month links each day @phone", async ({ page }) => {
  await page.goto("/#/time/month");
  await expect(headline(page)).toContainText("in December");
  await page.getByRole("link", { name: "Previous month" }).click();
  await expect(headline(page)).toContainText("in November");
  await page.getByRole("link", { name: "Next month" }).click();
  await page.getByRole("link", { name: /^Tuesday, December 8/ }).click();
  await expect(page).toHaveURL(/day=2026-12-08/);
});
