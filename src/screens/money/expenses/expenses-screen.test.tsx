// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"fetch":{"virtualServers":[{"url":"http://localhost:3000/src","directory":"./src"}]}}}
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { eq } from "drizzle-orm";
import { afterEach, expect, test, vi } from "vitest";
import { draftInvoice } from "@/data/drafts";
import { issueInvoice } from "@/data/invoices";
import { meOf } from "@/data/me";
import { business, clients, expenses } from "@/data/schema";
import type { Native } from "@/native/native";
import { SAMPLE_NOW } from "@/sample/fill";
import { ExpensesScreen } from "./expenses-screen";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

async function show(address = "", { empty = false, arrange = async (_native: Native) => {} } = {}) {
  const native = await openForTest({ empty });
  await arrange(native);
  const view = render(<ExpensesScreen params={new URLSearchParams(address)} />);
  await screen.findByRole("heading", { level: 1 });
  const saved = (description: string) =>
    native.store.read(async (tx) => (await tx.select().from(expenses).where(eq(expenses.description, description)))[0]);
  return { native, saved, user: userEvent.setup(), ...view };
}

const headline = () => screen.getByRole("heading", { level: 1 }).textContent;
const rowOf = (text: string) => {
  const row = screen
    .getAllByRole("listitem")
    .find((item) => item.textContent?.includes(text) && !item.querySelector("li"));
  return within(row!);
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const field = <T extends HTMLElement>(name: string) => within(screen.getByRole("dialog")).getByLabelText<T>(name);
const pdf = (name = "Receipt.pdf") => new File(["%PDF-1.7"], name, { type: "application/pdf" });

const billNorthline = (native: Native) =>
  native.store.write(async (tx) => {
    const me = await meOf(tx);
    const [northline] = await tx.select().from(clients).where(eq(clients.name, "Northline Freight"));
    await issueInvoice(tx, me, await draftInvoice(tx, me, northline!.id), SAMPLE_NOW);
  });

test("the headline says what the year cost and how much is still to bill", async () => {
  await show();
  expect(headline()).toBe("$1,747.78 spent in 2026.$433.80 is still to bill.");
});

test("one month shows only its own, with what it went on by category", async () => {
  await show("when=2026-12");
  expect(headline()).toMatch(/^\$273\.80 spent in December 2026\./);
  expect(screen.queryByText("Photos for the home page")).toBeNull();
  const categories = screen.getByRole("heading", { name: "By category" }).parentElement!;
  expect([...categories.querySelectorAll("li")].map((row) => row.textContent)).toEqual([
    "Equipment$219",
    "Supplies$38",
    "Driving$16.80",
  ]);
  expect(screen.getByRole("link", { name: "All of 2026" }).getAttribute("href")).toBe("#/money/expenses?when=2026");
});

test("each month of the picture opens that month, and one to come opens nothing", async () => {
  await show();
  const months = within(screen.getByRole("list", { name: "Months" }));
  expect(months.getAllByRole("link")).toHaveLength(12);
  expect(months.getByRole("link", { name: "November 2026, $223" }).getAttribute("href")).toBe(
    "#/money/expenses?when=2026-11",
  );
});

test("a row says what it was, who for, and where the client's part of it stands", async () => {
  await show("when=2026", { arrange: billNorthline });
  const drive = rowOf("To their depot and back");
  expect(drive.getByText("24 miles, Northline Freight, Dispatch board")).toBeTruthy();
  expect(drive.getByRole("link", { name: "On 1042" })).toBeTruthy();
  expect(rowOf("Photos for the home page").getByText("Charged $198")).toBeTruthy();
  expect(rowOf("Lunch with the front desk").getByText("You pay")).toBeTruthy();
});

test("what is on an invoice with its number can't be opened to change, and its receipt still can", async () => {
  await show("when=2026", { arrange: billNorthline });
  const drive = rowOf("To their depot and back");
  expect(drive.queryByRole("button", { name: "To their depot and back" })).toBeNull();
  expect(drive.getByRole("button", { name: /^Add a receipt/ })).toBeTruthy();
});

test("an expense a client pays back says what they are charged, and is saved with its receipt", async () => {
  const { user, saved, native } = await show("when=2026&new=expense");
  await user.type(field("Amount"), "45");
  await user.type(field("What it was for"), "Train to the office");
  await user.selectOptions(field("Category"), "Travel");
  await user.selectOptions(field("Who it was for"), "Harbor Dental, Online booking");
  await user.type(field("Add on top, percent"), "10");
  expect(screen.getByText("They are charged $49.50.")).toBeTruthy();
  await user.upload(field("Receipt, if you have one"), pdf());
  await user.click(button("Add expense"));
  await waitFor(() => expect(window.location.hash).toBe("#/money/expenses?when=2026"));
  expect(await saved("Train to the office")).toMatchObject({
    amountCents: 4_500,
    billable: true,
    markupBasisPoints: 1_000,
    spentOn: "2026-12-09",
  });
  await user.click(rowOf("Train to the office").getByRole("button", { name: "Open Receipt.pdf" }));
  expect((await screen.findByText("Saved in Downloads as Receipt.pdf")).textContent).toBeTruthy();
  expect(vi.mocked(native.saveFile).mock.calls[0]![1]).toEqual(new TextEncoder().encode("%PDF-1.7"));
});

test("a drive shows what it comes to at the rate in Settings", async () => {
  const { user, saved } = await show("new=expense");
  await user.click(button("It was a drive"));
  await user.type(field("Miles"), "12.5");
  expect(screen.getByText("$8.75 at $0.70 a mile")).toBeTruthy();
  await user.type(field("What it was for"), "To the print shop");
  await user.click(button("Add expense"));
  await waitFor(async () =>
    expect(await saved("To the print shop")).toMatchObject({
      amountCents: 875,
      category: "driving",
      clientId: null,
      billable: false,
    }),
  );
});

test("the first drive asks what each one comes to, and keeps it for the next", async () => {
  const { user, native, saved } = await show("new=expense", { empty: true });
  expect(headline()).toBe("No expenses written down yet.");
  await user.click(button("It was a drive"));
  await user.selectOptions(field("You count in"), "Kilometers");
  await user.type(field("Kilometers"), "40");
  await user.type(field("What it was for"), "To the fair");
  await user.click(button("Add expense"));
  expect((await screen.findByRole("alert")).textContent).toBe("Enter what each one comes to, such as 0.70.");
  await user.type(field("What each one comes to"), "0.5");
  await user.click(button("Add expense"));
  await waitFor(async () =>
    expect(await saved("To the fair")).toMatchObject({ amountCents: 2_000, distanceUnit: "km" }),
  );
  const [kept] = await native.store.read((tx) => tx.select().from(business));
  expect(kept).toMatchObject({ distanceUnit: "km", distanceRate: 500 });
});

test("what can't be saved says why and keeps what was typed", async () => {
  const { user, saved } = await show("new=expense");
  await user.type(field("What it was for"), "Stamps");
  await user.click(button("Add expense"));
  expect((await screen.findByRole("alert")).textContent).toBe("Enter what you spent, such as 45 or 12.50.");
  await user.type(field("Amount"), "9");
  await user.upload(field("Receipt, if you have one"), new File(["hello"], "Note.pdf", { type: "application/pdf" }));
  await user.click(button("Add expense"));
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toBe("A receipt is a picture or a PDF. Choose one of those."),
  );
  expect(await saved("Stamps")).toBeUndefined();
  expect(field<HTMLInputElement>("What it was for").value).toBe("Stamps");
});

test("an expense is changed from its row, and deleted after asking once more", async () => {
  const { user, saved } = await show("when=2026-12");
  await user.click(button("Tablet for testing the driver app"));
  const amount = field("Amount");
  await user.clear(amount);
  await user.type(amount, "199.99");
  await user.click(button("Save expense"));
  await waitFor(async () => expect((await saved("Tablet for testing the driver app"))?.amountCents).toBe(19_999));
  await user.click(button("Tablet for testing the driver app"));
  const dialog = within(screen.getByRole("dialog"));
  await user.click(dialog.getByRole("button", { name: /Delete/ }));
  expect(await saved("Tablet for testing the driver app")).toBeTruthy();
  await user.click(button("Delete for good"));
  await waitFor(() => expect(screen.queryByText("Tablet for testing the driver app")).toBeNull());
});

test("a receipt that is a picture opens in the window", async () => {
  const { user } = await show("when=2026-12");
  // A real window says that it closed, also when the page closes it.
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
  await user.click(button("Open Receipt for paper.png"));
  const picture = await screen.findByRole("img", { name: "Receipt for paper.png" });
  expect(picture.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
  await user.click(button("Save a copy"));
  const saved = await screen.findByText("Saved in Downloads as Receipt for paper.png");
  expect(saved.title).toBe("/Downloads/Receipt for paper.png");
  expect(screen.queryByRole("img", { name: "Receipt for paper.png" })).toBeNull();
});

test("what is shown is saved as a file a spreadsheet opens", async () => {
  const { user, native } = await show("when=2026-12");
  await user.click(button("Save as CSV"));
  expect(await screen.findByText("Saved to /Downloads/expenses-2026-12.csv")).toBeTruthy();
  const [, bytes] = vi.mocked(native.saveFile).mock.calls[0]!;
  expect(new TextDecoder().decode(bytes).trim().split("\r\n")).toHaveLength(4);
});
