import { expect, test } from "./helpers";

const headline = "h1";

test("the missing time can be added, and the day adds up @phone", async ({ page }) => {
  await page.goto("/today");
  await expect(page.locator(headline)).toHaveText("$471 earned today,and $82 about to slip by.");
  await page.getByRole("button", { name: "Add to Harbor" }).click();
  await expect(page.locator(headline)).toHaveText("$553 earned today.");
});

test("a break is not asked about again", async ({ page }) => {
  await page.goto("/today");
  await page.getByRole("button", { name: "It was a break" }).click();
  await expect(page.locator(headline)).toHaveText("$471 earned today.");
  await page.reload();
  await expect(page.locator(headline)).toHaveText("$471 earned today.");
});

test("time can be typed in plain words @phone", async ({ page }) => {
  await page.goto("/today");
  const box = page.getByLabel("Add time in your own words");
  await box.fill("45m call with Harbor at 2");
  await box.press("Enter");
  await expect(page.locator(headline)).toContainText("$561 earned today");
  await expect(page.getByText("Call with Harbor")).toBeVisible();
  await expect(box).toHaveValue("");

  await box.fill("1h Northline at 9");
  await box.press("Enter");
  await expect(page.getByText("You already have Harbor Dental from 8:30 to 10:00.")).toBeVisible();
  await expect(box).toHaveValue("1h Northline at 9");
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
