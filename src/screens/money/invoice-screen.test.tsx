// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { eq } from "drizzle-orm";
import { afterEach, expect, test } from "vitest";
import { draftInvoice, saveLine, updateDraft } from "@/data/drafts";
import { addPayment, cancelInvoice, issueInvoice } from "@/data/invoices";
import { meOf } from "@/data/me";
import { bank, clients, invoices } from "@/data/schema";
import type { Native } from "@/native/native";
import { SAMPLE_NOW, SAMPLE_TODAY } from "@/sample/fill";
import { InvoiceScreen } from "./invoice-screen";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

/** The sample's unbilled Harbor Dental hours on a draft: $2,340. */
const harborDraft = (native: Native) =>
  native.store.write(async (tx) => {
    const [harbor] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.name, "Harbor Dental"));
    return draftInvoice(tx, await meOf(tx), harbor!.id);
  });

const numbered = (native: Native, number: number) =>
  native.store.write(async (tx) => {
    const [row] = await tx.select({ id: invoices.id }).from(invoices).where(eq(invoices.number, number));
    return row!.id;
  });

const issue = (native: Native, id: string) =>
  native.store.write(async (tx) => issueInvoice(tx, await meOf(tx), id, SAMPLE_NOW));

const noBank = (native: Native) => native.store.write((tx) => tx.update(bank).set({ accountNumber: "", extra: "" }));

async function show(arrange: (native: Native) => Promise<string> = harborDraft) {
  const native = await openForTest();
  const id = await arrange(native);
  render(<InvoiceScreen id={id} />);
  await screen.findByRole("heading", { level: 1 });
  return { native, id, user: userEvent.setup() };
}

const headline = () => screen.getByRole("heading", { level: 1 }).textContent;
const sheet = () => screen.getByRole("article");
const said = () => sheet().textContent ?? "";
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string) => expect(screen.queryByRole("button", { name })).toBeNull();
const payHeading = () => screen.queryByRole("heading", { name: "How to pay" });

async function typeOver(user: ReturnType<typeof userEvent.setup>, field: HTMLElement, text: string) {
  await user.clear(field);
  if (text) await user.type(field, text);
}

test("the sheet shows who it is from and to, its number and dates, the lines, the total and how to pay", async () => {
  await show();
  for (const part of [
    "Pike Software",
    "118 Wharf Street",
    "For Harbor Dental",
    "Invoice1042",
    "DatedDec 9, 2026",
    "DueJan 8, 2027",
    "Online booking$2,340",
    "Booking page shows open times only",
    "1:30 at $120",
    "Total$2,340",
    "By bank transfer, by January 8. Please put the reference on it.",
    "ReferenceInvoice 1042",
    "Routing number000 000 000",
    "Account number0000 1234",
  ]) {
    expect(said()).toContain(part);
  }
  expect(sheet().getAttribute("data-look")).toBe("light");
});

test("discount, tax, payments and what is left are not on a sheet that has none", async () => {
  await show();
  for (const word of ["Subtotal", "Discount", "Tax", "Paid", "Left to pay"]) expect(said()).not.toContain(word);
});

test("discount, tax, a note and a part payment are shown when there are any", async () => {
  await show(async (native) => {
    const id = await harborDraft(native);
    await native.store.write((tx) =>
      updateDraft(tx, id, { termsDays: 14, discountCents: 34_000, taxBasisPoints: 500, note: "Thank you." }),
    );
    await issue(native, id);
    await native.store.write(async (tx) =>
      addPayment(tx, await meOf(tx), id, { amountCents: 100_000, receivedOn: SAMPLE_TODAY, note: "" }, SAMPLE_NOW),
    );
    return id;
  });
  for (const part of [
    "Subtotal$2,340",
    "Discount-$340",
    "Tax at 5%$100",
    "Total$2,100",
    "Paid Dec 9, 2026-$1,000",
    "Left to pay$1,100",
    "Thank you.",
  ]) {
    expect(said()).toContain(part);
  }
});

test("a draft's headline says it is ready to send", async () => {
  await show();
  expect(headline()).toBe("$2,340 to Harbor Dental,ready to send.");
});

test.each([
  [1041, "$1,567.50 to Northline Freight,due December 28."],
  [1040, "$940 to Marsh Bakery,9 days late."],
  [1039, "$2,220 to Harbor Dental,paid December 3."],
])("the headline of invoice %i says where its money is", async (number, expected) => {
  await show((native) => numbered(native, number));
  expect(headline()).toBe(expected);
  noButton("Change the lines");
});

test("a canceled invoice's headline says so", async () => {
  await show(async (native) => {
    const id = await numbered(native, 1041);
    await native.store.write((tx) => cancelInvoice(tx, id, SAMPLE_NOW));
    return id;
  });
  expect(headline()).toBe("$1,567.50 to Northline Freight,canceled.");
  expect(payHeading()).toBeNull();
  noButton("Change the lines");
});

test("a paid invoice no longer says how to pay, and one that is still due does", async () => {
  await show((native) => numbered(native, 1039));
  expect(headline()).toContain("paid");
  expect(payHeading()).toBeNull();
  cleanup();
  await show((native) => numbered(native, 1041));
  expect(payHeading()).toBeTruthy();
});

test("a draft with no bank details says so and links to Settings", async () => {
  await show(async (native) => {
    await noBank(native);
    return harborDraft(native);
  });
  expect(said()).toContain("Your bank details aren't on it yet, so add them in Settings.");
  expect(within(sheet()).getByRole("link", { name: "add them in Settings" }).getAttribute("href")).toBe("#/settings");
});

test("an issued invoice with no bank details prints nothing about paying", async () => {
  await show(async (native) => {
    await noBank(native);
    const id = await harborDraft(native);
    await issue(native, id);
    return id;
  });
  expect(payHeading()).toBeNull();
  expect(said()).not.toContain("Settings");
});

test("a line can be reworded, and Done puts the words on the sheet", async () => {
  const { user } = await show();
  await user.click(button("Change the lines"));
  await typeOver(user, screen.getByDisplayValue("Booking page shows open times only"), "Only open times are shown");
  await user.click(button("Done"));
  await waitFor(() => expect(said()).toContain("Only open times are shown"));
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(said()).toContain("Total$2,340");
});

test("a line can be taken off, and words typed in another line are kept", async () => {
  const { user } = await show();
  await user.click(button("Change the lines"));
  const other = screen.getByDisplayValue("Reminder texts before each visit");
  await typeOver(user, other, "Text reminders");
  await user.click(button("Take off Booking page shows open times only"));
  await waitFor(() => expect(screen.queryByDisplayValue("Booking page shows open times only")).toBeNull());
  expect(screen.getByDisplayValue("Text reminders")).toBeTruthy();
  expect(said()).toContain("Total$2,160");
});

test("a line of the person's own can be added and its amount changed", async () => {
  const { user } = await show();
  await user.click(button("Change the lines"));
  await user.type(screen.getByLabelText("A line of your own"), "Domain name");
  await user.type(screen.getByLabelText("Its amount"), "20");
  await user.click(button("Add line"));
  await waitFor(() => expect(said()).toContain("Total$2,360"));
  expect(screen.getByLabelText<HTMLInputElement>("A line of your own").value).toBe("");
  await typeOver(user, screen.getByLabelText("Amount"), "-40");
  await user.click(button("Done"));
  await waitFor(() => expect(said()).toContain("Total$2,300"));
  expect(said()).toContain("Domain name");
});

test("a new line with no amount is refused, and what was typed stays", async () => {
  const { user } = await show();
  await user.click(button("Change the lines"));
  await user.type(screen.getByLabelText("A line of your own"), "Domain name");
  await user.click(button("Done"));
  expect((await screen.findByRole("alert")).textContent).toBe("Enter an amount such as 250 or 99.50.");
  expect(screen.getByDisplayValue("Domain name")).toBeTruthy();
});

test("the window changes the days to pay, discount, tax and note", async () => {
  const { user } = await show();
  await user.click(button("Change the lines"));
  await user.click(button("Days to pay, discount, tax and note"));
  const dialog = within(screen.getByRole("dialog"));
  await typeOver(user, dialog.getByLabelText("Days to pay"), "7");
  await typeOver(user, dialog.getByLabelText("Discount"), "40");
  await typeOver(user, dialog.getByLabelText("Tax, percent"), "10");
  await user.type(dialog.getByLabelText("Note"), "See you in January.");
  await user.click(dialog.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(said()).toContain("Total$2,530"));
  expect(said()).toContain("DueDec 16, 2026");
  expect(said()).toContain("See you in January.");
});

test("a discount larger than the lines is refused in the window", async () => {
  const { user } = await show();
  await user.click(button("Change the lines"));
  await user.click(button("Days to pay, discount, tax and note"));
  const dialog = within(screen.getByRole("dialog"));
  await typeOver(user, dialog.getByLabelText("Discount"), "9000");
  await user.click(dialog.getByRole("button", { name: "Save changes" }));
  expect((await dialog.findByRole("alert")).textContent).toBe("The discount is more than the lines add up to.");
});

test("deleting a draft asks once more, then goes back to Money", async () => {
  const { native, id, user } = await show(async (native) => {
    const id = await harborDraft(native);
    await native.store.write((tx) => saveLine(tx, id, { description: "Domain name", amountCents: 2000 }));
    return id;
  });
  const drafts = () => native.store.read((tx) => tx.select().from(invoices).where(eq(invoices.id, id)));
  await user.click(button("Change the lines"));
  await user.click(button("Delete this draft"));
  expect(screen.getByRole("dialog").textContent).toContain(
    "Its hours, expenses and fixed prices stay yours to bill. A repeating bill on it isn’t billed again for that time.",
  );
  await user.click(button("Keep it"));
  expect(await drafts()).toHaveLength(1);
  await user.click(button("Delete this draft"));
  await user.click(button("Delete draft"));
  await waitFor(() => expect(window.location.hash).toBe("#/money"));
  expect(await drafts()).toHaveLength(0);
});

test("an invoice that isn't there says so, with a way back to Money", async () => {
  await show(async () => "nothing");
  expect(headline()).toBe("That invoice isn't here.");
  expect(screen.getByRole("link", { name: "Back to Money" }).getAttribute("href")).toBe("#/money");
});
