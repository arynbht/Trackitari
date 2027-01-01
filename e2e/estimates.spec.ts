import { expect, headline, test } from "./helpers";

test("an estimate gets its number and PDF, and a yes becomes a project @phone", async ({ page }) => {
  await page.goto("/#/money/estimates/new");
  await page.getByLabel("Client").selectOption("Harbor Dental");
  await page.getByLabel("Title").fill("Phone app");
  await page.getByLabel("Description").fill("First version");
  await page.getByLabel("Hours").fill("10");
  await expect(headline(page)).toHaveText("$1,200 for Harbor Dental, not sent yet.");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save the PDF" }).click();
  await page.getByRole("button", { name: "Number it and save the PDF" }).click();
  expect((await downloading).suggestedFilename()).toBe("Estimate 103 Harbor Dental.pdf");
  await expect(headline(page)).toHaveText("$1,200 is waiting for a yes from Harbor Dental.");
  await page.getByRole("button", { name: "Mark accepted" }).click();
  await page.getByRole("button", { name: "Make a project" }).click();
  await page.getByRole("button", { name: "Make the project" }).click();
  await expect(page).toHaveURL(/#\/projects\//);
});

test("a yes to a range with an optional line says what was agreed @phone", async ({ page }) => {
  await page.goto("/#/money/estimates/new");
  await page.getByLabel("Client").selectOption("Harbor Dental");
  await page.getByLabel("Title").fill("Phone app");
  await page.getByLabel("Description").fill("First version");
  await page.getByLabel("Hours").fill("10 to 14");
  await page.getByLabel("Tax, percent").fill("10");
  await page.getByRole("button", { name: "Add a fixed amount" }).click();
  const extra = page.getByRole("group", { name: "Line 2" });
  await extra.getByLabel("Description").fill("Spanish version");
  await extra.getByLabel("Amount").fill("400");
  await extra.getByLabel("Optional").check();
  await expect(headline(page)).toHaveText("$1,320 to $1,848 for Harbor Dental, not sent yet.");
  await page.getByRole("button", { name: "Save the PDF" }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Number it and save the PDF" }).click();
  await downloading;
  await page.getByRole("button", { name: "Mark accepted" }).click();
  const dialog = page.getByRole("dialog", { name: "What did they agree to?" });
  await dialog.getByLabel("Hours agreed for First version").fill("12");
  await dialog.getByLabel("Spanish version").check();
  await dialog.getByRole("button", { name: "Mark accepted" }).click();
  await expect(headline(page)).toHaveText("Harbor Dental said yes to $2,024.");
});

test("old hours come in from a file, once", async ({ page }) => {
  await page.goto("/#/import");
  const old = {
    name: "old.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Date,Client,Project,Hours\n2026-10-01,Lantern Press,Catalog,2\n"),
  };
  await page.getByLabel("CSV file").setInputFiles(old);
  await page.getByRole("button", { name: "Bring in 1 row, 2:00" }).click();
  await expect(page.getByText("Brought in 1 row, 2:00 from old.csv.")).toBeVisible();
  await page.getByLabel("CSV file").setInputFiles(old);
  await expect(page.getByRole("button", { name: "Nothing new to bring in" })).toBeDisabled();
});

test("estimates and old files fit the width of a phone @phone", async ({ page }) => {
  for (const screen of ["money/estimates", "money/estimates/new", "import", "settings/backups"]) {
    await page.goto(`/#/${screen}`);
    await expect(headline(page)).not.toBeEmpty();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, screen).toBeLessThanOrEqual(0);
  }
});
