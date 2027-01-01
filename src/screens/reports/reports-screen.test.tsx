// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { afterEach, expect, test, vi } from "vitest";
import { REPORT_PAGES } from "@/domain/report-pages";
import type { Native } from "@/native/native";
import { App } from "../../app";

vi.mock("../money/pdf-file", async (original) => {
  const { readFile } = await import("node:fs/promises");
  const font = (weight: string) => readFile(`src/ui/fonts/SchibstedGrotesk-${weight}.ttf`);
  return {
    ...(await original<object>()),
    paperFonts: async () => ({ regular: await font("Regular"), bold: await font("Bold") }),
  };
});

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

async function show(address: string, own: { empty?: boolean } & Partial<Native> = {}) {
  window.location.hash = address;
  const native = await openForTest(own);
  render(<App />);
  await screen.findByRole("heading", { level: 1 });
  return { native, user: userEvent.setup() };
}

const headline = () => screen.getByRole("heading", { level: 1 }).textContent;
const shown = () =>
  within(screen.getByRole("region", { name: "Figures" }))
    .getAllByRole("listitem")
    .map((row) => row.textContent);
const saved = (native: Native) => {
  const [name, bytes] = vi.mocked(native.saveFile).mock.lastCall!;
  return { name, text: new TextDecoder().decode(bytes) };
};

test("earnings stand by client, and a click shows them by month over the year", async () => {
  const { user } = await show("/reports");
  expect(headline()).toMatch(/^\$[\d,.]+ earned this month, \$\d+ for every hour worked\.$/);
  expect(shown()[0]).toMatch(/^Harbor Dental.* hours\$120 an hour\$0 billed\$2,220 paid\$[\d,.]+ earned$/);
  await user.click(screen.getByRole("link", { name: "This year" }));
  await user.click(await screen.findByRole("link", { name: "By month" }));
  await waitFor(() => expect(shown()[0]).toMatch(/^Oct 2026.*\$940 billed\$0 paid\$940 earned$/));
  expect(shown()).toHaveLength(3);
});

test("what is left after expenses stands under what was earned, with the person's own costs", async () => {
  await show("/reports?by=project");
  expect(screen.getByText(/^\$[\d,.]+ earned this month, less \$273\.80 spent, leaves \$[\d,.]+\.$/)).toBeTruthy();
  const left = within(screen.getByRole("table", { name: /^Left after expenses by project/ }));
  expect(left.getByRole("row", { name: /^Your own costs/ }).textContent).toBe("Your own costsEarned$0Spent$38Left-$38");
});

test("two days of one's own are kept in the address, and days the wrong way round are refused", async () => {
  const { user } = await show("/reports?by=project");
  const [from, to] = [screen.getByLabelText("First day"), screen.getByLabelText("Last day")];
  await user.clear(from);
  await user.type(from, "2026-11-20");
  await user.clear(to);
  await user.type(to, "2026-11-10");
  await user.click(screen.getByRole("button", { name: "Show these days", hidden: true }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/^Choose a first and a last day/);
  await user.clear(to);
  await user.type(to, "2026-11-30");
  await user.click(screen.getByRole("button", { name: "Show these days", hidden: true }));
  await waitFor(() => expect(window.location.hash).toBe("#/reports?from=2026-11-20&to=2026-11-30&by=project"));
  await waitFor(() => expect(headline()).toContain("from Nov 20 to Nov 30"));
});

test("a report is saved as a CSV, and says where it went", async () => {
  const { native, user } = await show("/reports");
  await user.click(screen.getByRole("button", { name: "Save as CSV" }));
  expect((await screen.findByText(/^Saved to/)).textContent).toBe(
    "Saved to /Downloads/Earned by client 2026-12-01 to 2026-12-31.csv",
  );
  expect(saved(native).text).toContain("Client,Hours,Billable hours,Earned (USD),Billed (USD),Paid (USD)");
});

test("a file that can't be saved says why", async () => {
  const { user } = await show("/reports", {
    saveFile: async () => {
      throw new Error("Full");
    },
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await user.click(screen.getByRole("button", { name: "Save as CSV" }));
  expect((await screen.findByRole("alert")).textContent).toBe("The file didn't save. Try again.");
});

test("a client's work is chosen, priced when asked, and saved as a PDF", async () => {
  const { native, user } = await show("/reports/client");
  await user.selectOptions(screen.getByLabelText("Client"), "Northline Freight");
  await waitFor(() => expect(headline()).toMatch(/^[\d:]+ for Northline Freight this month\.$/));
  expect(screen.queryByText("$95", { exact: false })).toBeNull();
  await user.click(screen.getByLabelText("Show what the work costs"));
  await waitFor(() => expect(headline()).toMatch(/worth \$[\d,.]+\.$/));
  await user.click(screen.getByRole("button", { name: "Save as PDF" }));
  await screen.findByText(/^Saved to/);
  expect(saved(native).name).toBe("Work for Northline Freight 2026-12-01 to 2026-12-31.pdf");
  expect(saved(native).text).toMatch(/^%PDF-/);
});

test("what is owed stands by how late it is, over how long clients take to pay", async () => {
  await show("/reports/owed");
  expect(headline()).toBe("You are owed $2,507.50,and $940 of it is late.");
  const owed = within(screen.getByRole("table", { name: "Owed, by how late it is" }));
  expect(owed.getByRole("row", { name: /^Marsh Bakery/ }).textContent).toBe(
    "Marsh BakeryUp to 30 days late$940Owed$940",
  );
  const speed = within(screen.getByRole("table", { name: "How long clients take to pay" }));
  expect(speed.getByRole("row", { name: /^Harbor Dental/ }).textContent).toBe(
    "Harbor DentalInvoices paid1Days to pay, on average13Longest13Paid late0",
  );
});

test("a year has a column for every week, with its hours and days", async () => {
  await show("/reports/days");
  expect(headline()).toMatch(/^\d+ days worked in 2026, and [\d:]+ in a usual week\.$/);
  const weeks = within(screen.getByRole("list", { name: "The weeks of 2026" })).getAllByRole("listitem");
  expect(weeks).toHaveLength(53);
  expect(weeks.at(-4)!.textContent).toMatch(/^Week of Dec 7: [\d:]+ on 3 days/);
});

test("the accountant's file has the year's invoices and payments", async () => {
  const { native, user } = await show("/reports/accounts");
  expect(headline()).toBe("3 invoices, 1 payment, and 10 expenses this year.");
  await user.click(screen.getByRole("button", { name: "Save the file" }));
  await screen.findByText(/^Saved to/);
  expect(saved(native).name).toBe("Accounts 2026-01-01 to 2026-12-31.csv");
  expect(saved(native).text).toContain("2026-12-03,Payment,,1039,Harbor Dental,,,Bank transfer,,,,2220.00,USD,");
});

test.each(REPORT_PAGES.map(({ href }) => href))(
  "with nothing in the app yet, %s says what comes here",
  async (href) => {
    const { native } = await show("/today", { empty: true });
    const { business } = await import("@/data/schema");
    await native.store.write((tx) => tx.update(business).set({ started: true }));
    cleanup();
    window.location.hash = href;
    render(<App />);
    await waitFor(() => expect(headline()).toMatch(/^(No|Nothing|Nobody|Everything|There is no) /));
    expect(screen.getByRole("navigation", { name: "Reports" })).toBeTruthy();
  },
);

test("Time and Money lead to the reports, and the box finds them", async () => {
  const { user } = await show("/money");
  expect(screen.getByRole("link", { name: "Reports" }).getAttribute("href")).toBe("#/reports");
  await user.click(screen.getByRole("button", { name: "Find anything, or add time" }));
  await user.type(screen.getByRole("combobox"), "accountant");
  await user.click(await screen.findByRole("option", { name: /For your accountant/ }));
  await waitFor(() => expect(window.location.hash).toBe("#/reports/accounts"));
});
