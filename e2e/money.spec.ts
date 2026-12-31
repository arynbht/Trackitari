import { expect, test } from "./helpers";

test("time becomes an invoice, the client pays it, and the money page knows", async ({ page, browser }) => {
  await page.goto("/money");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("You are owed $1,890");
  await page.getByRole("button", { name: "Draft an invoice for Harbor Dental" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("$2,385 for Harbor Dental");

  await page.getByRole("button", { name: "Take off Text message credits" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("$2,340");
  await page.getByLabel("Tax, in %").fill("5.5");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("$2,468.70");

  await page.getByRole("button", { name: "Send invoice" }).click();
  await page.getByRole("button", { name: /^Email it to/ }).click();
  await expect(page.getByRole("heading", { name: "INV-0041 is ready" })).toBeVisible();
  const link = await page.getByLabel("Link", { exact: true }).inputValue();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Harbor Dental owes $2,468.70 by Jan 8");
  await expect(page.getByRole("button", { name: /Reword/ })).toHaveCount(0);

  // The client has no account, only the link.
  const client = await (await browser.newContext()).newPage();
  await client.goto(new URL(link).pathname);
  await expect(client.getByRole("heading", { level: 1 })).toContainText("You owe Pike Software $2,468.70");
  await client.getByRole("link", { name: /INV-0041/ }).click();
  await expect(client.getByRole("button", { name: "Pay $2,468.70" })).toBeVisible();
  const pdf = await client.request.get(`${client.url()}/pdf`);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  await client.getByRole("button", { name: "Pay $2,468.70" }).click();
  await expect(client.getByRole("status")).toContainText("This invoice is paid");

  await page.goto("/money");
  await expect(page.getByRole("link", { name: /Harbor Dental INV-0041 Paid/ })).toBeVisible();
});

test("a link that is wrong opens nothing @phone", async ({ page }) => {
  const response = await page.goto("/c/not-a-real-link");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link doesn't work any more.");
  expect(await response?.headerValue("cache-control")).toContain("no-store");
});

test("a payment written down settles a late invoice @phone", async ({ page }) => {
  await page.goto("/money");
  await page.getByRole("link", { name: /Marsh Bakery INV-0038/ }).click();
  await page.getByRole("button", { name: "Record a payment" }).click();
  await page.getByLabel("Amount").fill("941");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Record the payment" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Only $940 is left to pay on this invoice.");
  await page.getByLabel("Amount").fill("940");
  await dialog.getByRole("button", { name: "Record the payment" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Marsh Bakery paid INV-0038 in full.");
});

test("voiding an invoice puts its time back", async ({ page }) => {
  await page.goto("/money");
  await page.getByRole("link", { name: /Northline Freight INV-0040/ }).click();
  await page.getByRole("button", { name: "Void this invoice" }).click();
  await page.getByLabel("Why").fill("Sent to the wrong office");
  await page.getByRole("button", { name: "Void it" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("INV-0040 is void. Nobody owes it.");
  await page.goto("/money");
  await expect(page.getByRole("listitem").filter({ hasText: "Northline Freight" }).first()).toContainText("$2,580.83");
});
