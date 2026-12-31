import { expect, headline, test } from "./helpers";

test("a new client gets a project, and time can be logged to it straight away @phone", async ({ page }) => {
  await page.goto("/#/clients");
  await page.getByRole("button", { name: "Add a client" }).first().click();
  const window = page.getByRole("dialog", { name: "Add a client" });
  await window.getByRole("button", { name: "Add client" }).click();
  await expect(window.getByRole("alert")).toBeVisible();
  await window.getByLabel("Name", { exact: true }).fill("Osprey Kayaks");
  await window.getByLabel("Hourly rate").fill("80");
  await window.getByLabel("First project").fill("Booking page");
  await window.getByRole("button", { name: "Add client" }).click();
  await expect(window).toBeHidden();

  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("button", { name: "Time", exact: true }).click();
  const time = page.getByRole("dialog", { name: "Add time" });
  await time.getByLabel("Client and project").selectOption({ label: "Osprey Kayaks, Booking page" });
  await time.getByLabel("What you did").fill("First call");
  await time.getByLabel("Length").fill("30m");
  await time.getByRole("button", { name: "Save", exact: true }).click();
  await expect(time).toBeHidden();
  await page.getByRole("link", { name: /^Osprey Kayaks/ }).click();
  await expect(headline(page)).toContainText("Osprey Kayaks");
  await expect(headline(page)).toContainText("$40");
});

test("a person and a note are kept with the client", async ({ page }) => {
  await page.goto("/#/clients");
  await page.getByRole("link", { name: /^Marsh Bakery/ }).click();
  await page.getByRole("button", { name: "Add a person" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Ada Marsh");
  await page.getByLabel("Email", { exact: true }).fill("ada@marshbakery.example");
  await page.getByRole("button", { name: "Add person" }).click();
  await expect(page.getByRole("link", { name: "ada@marshbakery.example" })).toBeVisible();

  await page.getByRole("button", { name: "Write one" }).click();
  await page.getByLabel("Note", { exact: true }).fill("Closed on Mondays");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByText("Closed on Mondays")).toBeVisible();
  await page.getByRole("button", { name: "Delete this note" }).first().click();
  await page.getByRole("button", { name: "Delete for good" }).click();
  await expect(page.getByText("Closed on Mondays")).toHaveCount(0);
});

test("a project's task is added, finished and opened again @phone", async ({ page }) => {
  await page.goto("/#/clients");
  await page.getByRole("link", { name: /^Northline Freight/ }).click();
  await page
    .getByRole("link", { name: /Dispatch board/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Add a task" }).click();
  await page.getByLabel("Task", { exact: true }).fill("Print the route sheet");
  await page.getByLabel("How long it should take").fill("2:30");
  await page.getByRole("button", { name: "Add task" }).click();
  const tick = page.getByRole("checkbox", { name: "Print the route sheet is finished" });
  await tick.check();
  await expect(page.getByText("Finished Dec 9")).toBeVisible();
  await tick.uncheck();
  await expect(tick).not.toBeChecked();
});

test("a project turns into a fixed price, is copied, and is archived and brought back", async ({ page }) => {
  await page.goto("/#/clients");
  await page.getByRole("link", { name: /^Calloway Architects/ }).click();
  await page
    .getByRole("link", { name: /New website/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Change", exact: true }).click();
  const window = page.getByRole("dialog", { name: "Change this project" });
  await window.getByLabel("How it bills").selectOption("price");
  await window.getByRole("button", { name: "Save project" }).click();
  await expect(window.getByRole("alert")).toHaveText("Enter the price you agreed.");
  await window.getByLabel("Price").fill("3000");
  await window.getByRole("button", { name: "Save project" }).click();
  await expect(window).toBeHidden();
  await expect(page.getByText("$3,000").first()).toBeVisible();

  await page.getByRole("button", { name: "Copy project" }).click();
  const copy = page.getByRole("dialog", { name: "Copy this project" });
  await copy.getByLabel("Name").fill("Second website");
  await copy.getByRole("button", { name: "Copy project" }).click();
  await expect(headline(page)).toContainText("Second website");

  await page.getByRole("button", { name: "Archive project" }).click();
  await page.getByRole("button", { name: "Bring it back" }).click();
  await expect(page.getByRole("button", { name: "Start timer" })).toBeVisible();
});
