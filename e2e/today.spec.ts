import { expect, headline, test } from "./helpers";

test("time can be typed in plain words @phone", async ({ page, isMobile }) => {
  await page.goto("/");
  await expect(headline(page)).toContainText("$471 earned today");
  if (!isMobile) await page.keyboard.press("Control+k");
  const box = isMobile ? page.getByLabel("Add time in your own words") : page.getByLabel("What to find or add");
  await box.fill("45m call with Harbor at 2");
  if (!isMobile) await expect(page.getByRole("option", { name: /^Add 0:45 to Harbor Dental/ })).toBeVisible();
  await box.press("Enter");
  await expect(headline(page)).toContainText("$561 earned today");
  await expect(page.getByText("Call with Harbor")).toBeVisible();

  if (!isMobile) await page.keyboard.press("Control+k");
  await box.fill("1h Northline at 9");
  if (!isMobile) await expect(page.getByRole("option", { name: /^Add 1:00 to Northline/ })).toBeVisible();
  await box.press("Enter");
  await expect(page.getByText("You already have Harbor Dental from 8:30 to 10:00.")).toBeVisible();
  await expect(box).toHaveValue("1h Northline at 9");
});

test("one box finds a client, a project and work done weeks ago @phone", async ({ page }) => {
  await page.goto("/#/clients");
  await page.getByRole("button", { name: "Find anything, or add time" }).click();
  const box = page.getByLabel("What to find or add");
  await box.fill("dispatch");
  await expect(page.getByRole("option", { name: /Dispatch board/ }).first()).toBeVisible();
  await box.fill("calloway arch");
  await expect(page.getByRole("option", { name: /Calloway Architects/ }).first()).toBeVisible();
  await box.press("Enter");
  await expect(headline(page)).toContainText("Calloway Architects");
});

test("time can be added from any page @phone", async ({ page }) => {
  await page.goto("/#/clients");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("button", { name: "Time", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Add time" })).toBeVisible();
});

test("the timer stops, and the next one starts @phone", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Stop at 1:21" }).click();
  await page.getByRole("button", { name: "Start a timer" }).click();
  const window = page.getByRole("dialog", { name: "Start a timer" });
  await window.getByLabel("Client and project").selectOption({ label: "Northline Freight, Dispatch board" });
  await window.getByLabel("What you did").fill("Driver calls");
  await window.getByRole("button", { name: "Start" }).click();
  await expect(window).toBeHidden();
  await expect(page.getByText("Running now")).toBeVisible();
  await expect(page.getByText("Driver calls", { exact: true })).toBeVisible();
});

test("logged time can be changed and deleted", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^Northline Freight/ }).click();
  const window = page.getByRole("dialog", { name: "Change this time" });
  await expect(window.getByLabel("Started")).toHaveValue("10:15");
  await window.getByLabel("Length").fill("1:00");
  await window.getByRole("button", { name: "Save" }).click();
  await expect(headline(page)).toContainText("$423.50 earned today");

  await page.getByRole("button", { name: /^Northline Freight/ }).click();
  await window.getByRole("button", { name: "Delete this time" }).click();
  await expect(headline(page)).toContainText("$328.50 earned today");
});

test("another day opens from the week", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /Tuesday, December 8/ }).click();
  await expect(headline(page)).toContainText("earned on Tuesday.");
  await expect(page.getByText("Driver app keeps working with no signal")).toBeVisible();
});

test("no screen scrolls sideways @phone", async ({ page }) => {
  for (const screen of ["today", "time", "time/month", "time/log", "clients", "settings"]) {
    await page.goto(`/#/${screen}`);
    await expect(headline(page)).not.toBeEmpty();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, screen).toBeLessThanOrEqual(0);
  }
});
