import { expect, test } from "./helpers";

test("at the end of the month everyone is billed at once @phone", async ({ page }) => {
  await page.goto("/money");
  await page.getByRole("link", { name: "Bill everyone" }).click();
  const headline = page.getByRole("heading", { level: 1 });
  // Some of Harbor's hours still wait for approval, so Harbor isn't ticked until someone says so.
  await expect(headline).toContainText("$1,795.83 is ready to bill.");
  await page.getByRole("checkbox", { name: /Harbor Dental/ }).check();
  await expect(headline).toContainText("$4,180.83 is ready to bill.");
  await page.getByRole("checkbox", { name: /Calloway Architects/ }).uncheck();
  await expect(headline).toContainText("$4,015.83 is ready to bill.");
  await page.getByRole("button", { name: "Draft 2 invoices" }).click();
  await expect(page).toHaveURL(/\/money$/);
  await expect(page.getByRole("button", { name: "Draft an invoice for Calloway Architects" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Draft an invoice for Harbor Dental" })).toHaveCount(0);
});

test("a retainer is set up once, and can be paused @phone", async ({ page }) => {
  await page.goto("/money/repeating");
  const headline = page.getByRole("heading", { level: 1 });
  await expect(headline).toContainText("$405 comes in every month.");
  await page.getByRole("button", { name: "Add a repeating bill" }).click();
  await page.getByLabel("Client").selectOption({ label: "Marsh Bakery" });
  await page.getByLabel("What it is for").fill("Looking after the order form");
  await page.getByLabel("Amount").fill("95");
  await page.getByRole("button", { name: "Add repeating bill" }).click();
  await expect(headline).toContainText("$500 comes in every month.");
  await page.getByRole("button", { name: /^Pause.*Looking after the order form/ }).click();
  await expect(headline).toContainText("$405 comes in every month.");
});

test("money spent for a client goes on their next invoice @phone", async ({ page }) => {
  await page.goto("/money/expenses");
  await page.getByRole("button", { name: "Add an expense" }).first().click();
  await page.getByLabel("Amount").fill("12.50");
  await page.getByLabel("What it was for").fill("Map tiles");
  await page.getByLabel("Client and project").selectOption({ label: "Calloway Architects, New website" });
  await page.getByRole("button", { name: "Add expense" }).click();
  await expect(page.getByText("Map tiles")).toBeVisible();
  await page.goto("/money");
  await page.getByRole("button", { name: "Draft an invoice for Calloway Architects" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("$177.50 for Calloway Architects");
});

test("an estimate is written and sent @phone", async ({ page }) => {
  await page.goto("/money/estimates");
  await page.getByRole("button", { name: "New estimate" }).click();
  await page.getByLabel("Client").selectOption({ label: "Marsh Bakery" });
  await page.getByLabel("Title").fill("Loyalty cards");
  await page.getByLabel("Description").fill("Design and build");
  await page.getByLabel("Hours").fill("8");
  await page.getByLabel("Rate an hour").fill("100");
  await page.getByRole("button", { name: "Send estimate" }).click();
  await page.getByRole("button", { name: "Send it" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("$800");
  await page.goto("/money/estimates");
  await expect(page.getByRole("link", { name: "Marsh Bakery Loyalty cards" })).toBeVisible();
});

test("an automation shows what it would do before it can be switched on @phone", async ({ page }) => {
  await page.goto("/automations");
  await page.getByRole("button", { name: "Add an automation" }).click();
  await page.getByRole("textbox", { name: "Days late" }).fill("1");
  await expect(page.getByRole("button", { name: "Switch it on" })).toHaveCount(0);
  await page.getByRole("button", { name: "Show what it would do" }).click();
  await expect(page.getByText("Right now this would email Marsh Bakery about INV-0038.")).toBeVisible();
  await page.getByRole("button", { name: "Switch it on" }).click();
  await expect(page.getByRole("switch", { name: /1 day late/ })).toBeChecked();
});

test("a paid invoice shows its history, and a draft has none @phone", async ({ page }) => {
  await page.goto("/money");
  await page
    .getByRole("link", { name: /INV-0039/ })
    .first()
    .click();
  const history = page.locator("section", { has: page.getByRole("heading", { name: "History" }) });
  await expect(history).toContainText("Nov 30, Jordan Pike sent it as INV-0039");
  await expect(history).toContainText("Dec 7, Jordan Pike recorded $1,320 received");
  await page.goto("/money");
  await page.getByRole("button", { name: "Draft an invoice for Calloway Architects" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("for Calloway Architects");
  await expect(page.getByRole("heading", { name: "History" })).toHaveCount(0);
});
