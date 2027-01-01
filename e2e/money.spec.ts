import { readFile } from "node:fs/promises";
import { expect, headline, test } from "./helpers";

test("a client's hours become a PDF with a number, and are marked paid", async ({ page }) => {
  await page.goto("/#/money");
  await page.getByRole("button", { name: "Draft invoice" }).first().click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save the PDF" }).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toMatch(/^Invoice 1042 .+\.pdf$/);
  const bytes = await readFile(await file.path());
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  await expect(page.getByRole("button", { name: "Change the lines" })).toHaveCount(0);
  await page.getByRole("button", { name: "Mark it paid" }).click();
  await page.getByRole("button", { name: "Save payment" }).click();
  await expect(headline(page)).toContainText("paid");
});
