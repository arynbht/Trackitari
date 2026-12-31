import { test as plain } from "@playwright/test";
import { expect, test } from "./helpers";

test("the time log narrows, keeps the choice as a view, and changes many at once", async ({ page }) => {
  await page.goto("/time/log");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("49:55 since November 30");

  await page.getByLabel("Client", { exact: true }).selectOption({ label: "Northline Freight" });
  await expect(page).toHaveURL(/client=/);
  await page.getByRole("link", { name: /^Not billed/ }).click();
  await expect(page).toHaveURL(/show=unbilled/);
  await page.getByRole("button", { name: "Save this view" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Northline to bill");
  await page.getByRole("button", { name: "Save view" }).click();
  await expect(page.getByRole("link", { name: "Northline to bill" })).toHaveAttribute("aria-current", "page");

  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download" }).click(),
  ]);
  expect(file.suggestedFilename()).toBe("time-2026-12-09.csv");

  await page.getByRole("checkbox", { name: "Choose all that are shown" }).check();
  await page.getByRole("button", { name: "Make not billable" }).click();
  await expect(page.getByText("No time fits what you chose.")).toBeVisible();
});

test("an address that makes no sense still shows the log @phone", async ({ page }) => {
  await page.goto("/time/log?client=x&project=1&task=&person=me&from=soon&to=2026-99-99&days=never&part=-4&find=%00");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("since November 30");
});

test("days are chosen by dragging across the weeks @phone", async ({ page }) => {
  await page.goto("/time/log");
  const edge = page.getByRole("slider", { name: "First day shown" });
  const box = await edge.boundingBox();
  if (!box) throw new Error("The edge isn't on the page.");
  await page.mouse.move(box.x + box.width / 2, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x - 60, box.y + 40, { steps: 6 });
  await page.mouse.up();
  await expect(page).toHaveURL(/from=2026-/);
  await edge.press("PageDown");
  await edge.press("PageDown");
  await expect(page.getByRole("heading", { level: 1 })).not.toContainText("November 30");
  await expect(edge).toBeFocused();
});

test("hours are typed into the week", async ({ page }) => {
  await page.goto("/time");
  await page.getByRole("button", { name: "Calloway Architects, New website, Tuesday, add time" }).focus();
  await page.keyboard.type("1.5");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Calloway Architects, New website, Tuesday, 1:30" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("20:31 this week");
});

test("the month links each day and each week @phone", async ({ page }) => {
  await page.goto("/time/month");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("39:31 in December");
  await page.getByRole("link", { name: "Previous month" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("in November");
  await page.getByRole("link", { name: "Next month" }).click();
  await page.getByRole("link", { name: /^Tuesday, December 8/ }).click();
  await expect(page).toHaveURL(/\/today\?day=2026-12-08/);
});

// The browser reports the lost connection as an error, so this one does without the check for errors.
plain("time added with no connection is kept, and logged once when it is back @phone", async ({ page, context }) => {
  await page.request.post("/demo/reset");
  await page.goto("/time");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("19:01 this week");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("button", { name: "Time", exact: true }).click();
  await context.setOffline(true);
  await page.getByLabel("Client and project").selectOption({ label: "Harbor Dental, Online booking" });
  await page.getByLabel("What you did").fill("On the train");
  await page.getByLabel("Length").fill("45m");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("0:45 for Harbor Dental on Dec 9 is kept on this device")).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText("The 0:45 kept on this device is logged now.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("19:46 this week");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("19:46 this week");
  await expect(page.getByText("kept on this device")).toHaveCount(0);
});
