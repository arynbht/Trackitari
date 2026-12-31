import { expect, test } from "./helpers";

const headline = "h1";

test("the missing time can be added, and the day adds up @phone", async ({ page }) => {
  await page.goto("/today");
  await expect(page.locator(headline)).toHaveText("$471 earned today,and $90 about to slip by.");
  await page.getByRole("button", { name: "Add to Harbor" }).click();
  await expect(page.locator(headline)).toHaveText("$561 earned today.");
});

test("a break is not asked about again", async ({ page }) => {
  await page.goto("/today");
  await page.getByRole("button", { name: "It was a break" }).click();
  await expect(page.locator(headline)).toHaveText("$471 earned today.");
  await page.reload();
  await expect(page.locator(headline)).toHaveText("$471 earned today.");
});

test("time can be typed in plain words @phone", async ({ page, isMobile }) => {
  await page.goto("/today");
  if (!isMobile) await page.keyboard.press("Control+k");
  const box = isMobile ? page.getByLabel("Add time in your own words") : page.getByLabel("What to find or add");
  await box.fill("45m call with Harbor at 2");
  if (!isMobile) await expect(page.getByRole("option", { name: /^Add 0:45 to Harbor Dental/ })).toBeVisible();
  await box.press("Enter");
  await expect(page.locator(headline)).toContainText("$561 earned today");
  await expect(page.getByText("Call with Harbor")).toBeVisible();

  if (!isMobile) await page.keyboard.press("Control+k");
  await box.fill("1h Northline at 9");
  if (!isMobile) await expect(page.getByRole("option", { name: /^Add 1:00 to Northline/ })).toBeVisible();
  await box.press("Enter");
  await expect(page.getByText("You already have Harbor Dental from 8:30 to 10:00.")).toBeVisible();
  await expect(box).toHaveValue("1h Northline at 9");
});

test("one box finds a client, an invoice and work done months ago @phone", async ({ page }) => {
  await page.goto("/money");
  await page.getByRole("button", { name: "Find anything, or add time" }).click();
  const box = page.getByLabel("What to find or add");
  await box.fill("INV-0038");
  await expect(page.getByRole("option", { name: /INV-0038 Marsh Bakery/ })).toBeVisible();
  await box.fill("lunch menus");
  await expect(page.getByRole("option", { name: /Lunch menus Fernwood School/ }).first()).toBeVisible();
  await box.fill("calloway arch");
  await expect(page.getByRole("option", { name: /Calloway Architects Client/ })).toBeVisible();
  await box.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Calloway Architects");
});

test("time can be started from any page @phone", async ({ page }) => {
  await page.goto("/reports");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("button", { name: "Time", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Add time" })).toBeVisible();
});

test("the timer stops, and the next one starts @phone", async ({ page }) => {
  await page.goto("/today");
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
  await page.goto("/today");
  await page.getByRole("button", { name: /^Northline Freight/ }).click();
  const window = page.getByRole("dialog", { name: "Change this time" });
  await expect(window.getByLabel("Started")).toHaveValue("10:15");
  await window.getByLabel("Length").fill("1:00");
  await window.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(headline)).toContainText("$423.50 earned today");

  await page.getByRole("button", { name: /^Northline Freight/ }).click();
  await window.getByRole("button", { name: "Delete this time" }).click();
  await expect(page.locator(headline)).toContainText("$328.50 earned today");
});

test("another day opens from the week", async ({ page }) => {
  await page.goto("/today");
  await page.getByRole("link", { name: /Tuesday, December 8/ }).click();
  await expect(page.locator(headline)).toHaveText("$833.33 earned on Tuesday.");
  await expect(page.getByText("Driver app keeps working with no signal")).toBeVisible();
});

test("no page scrolls sideways @phone", async ({ page }) => {
  const money = [
    "/money",
    "/money/close",
    "/money/estimates",
    "/money/estimates/new",
    "/money/repeating",
    "/money/expenses",
  ];
  const rest = ["/settings", "/connections", "/team", "/import", "/automations"];
  for (const path of ["/today", "/time", "/clients", "/reports", ...money, ...rest]) {
    await page.goto(path);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, path).toBeLessThanOrEqual(0);
  }
});
