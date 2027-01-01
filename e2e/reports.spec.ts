import { readFile } from "node:fs/promises";
import { expect, headline, test } from "./helpers";

test("reports open from Money, for a chosen time, and are saved as files @phone", async ({ page }) => {
  await page.goto("/#/money");
  await page.getByRole("link", { name: "Reports", exact: true }).click();
  await expect(headline(page)).toContainText("earned this month");
  await page.getByRole("link", { name: "This year" }).click();
  await page.getByRole("link", { name: "By month" }).click();
  await expect(page.getByRole("link", { name: "Nov 2026" }).first()).toBeVisible();
  await expect(page.getByRole("table", { name: "Left after expenses by month" })).toContainText("Nov 2026");

  const [csv] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save as CSV", exact: true }).click(),
  ]);
  expect(csv.suggestedFilename()).toBe("Earned by month 2026-01-01 to 2026-12-31.csv");
  expect(await readFile(await csv.path(), "utf8")).toContain("Nov 2026");
});

test("one client's work is saved as a PDF to send @phone", async ({ page, isMobile }) => {
  await page.goto("/#/reports");
  if (isMobile) await page.getByText("All reports").click();
  await page.getByRole("link", { name: "For a client" }).filter({ visible: true }).click();
  await page.getByLabel("Client", { exact: true }).selectOption({ label: "Harbor Dental" });
  await expect(headline(page)).toContainText("for Harbor Dental this month");
  const [pdf] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save as PDF" }).click(),
  ]);
  expect(pdf.suggestedFilename()).toBe("Work for Harbor Dental 2026-12-01 to 2026-12-31.pdf");
  expect((await readFile(await pdf.path())).subarray(0, 5).toString()).toBe("%PDF-");
});
