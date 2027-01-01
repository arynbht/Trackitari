// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"fetch":{"virtualServers":[{"url":"http://localhost:3000/src","directory":"./src"}]}}}
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { eq } from "drizzle-orm";
import { afterEach, expect, test, vi } from "vitest";
import { creditInvoice } from "@/data/credits";
import type { Tx } from "@/data/db";
import { billPrice, draftInvoice, updateDraft } from "@/data/drafts";
import { billDeposit, startProject } from "@/data/estimate-start";
import { answerEstimate, issueEstimate, saveEstimate } from "@/data/estimates";
import { issueInvoice } from "@/data/invoices";
import { meOf, type Me } from "@/data/me";
import { business, clients, estimates, invoices, payments } from "@/data/schema";
import type { Native } from "@/native/native";
import { SAMPLE_NOW } from "@/sample/fill";
import { InvoiceScreen } from "./invoice-screen";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

const harborDraft = (native: Native) =>
  native.store.write(async (tx) => {
    const [harbor] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.name, "Harbor Dental"));
    return draftInvoice(tx, await meOf(tx), harbor!.id);
  });

const issued = async (native: Native) => {
  const id = await harborDraft(native);
  await native.store.write(async (tx) => issueInvoice(tx, await meOf(tx), id, SAMPLE_NOW));
  return id;
};

const numbered = (number: number) => (native: Native) =>
  native.store.write(async (tx) => {
    const [row] = await tx.select({ id: invoices.id }).from(invoices).where(eq(invoices.number, number));
    return row!.id;
  });

async function show(arrange: (native: Native) => Promise<string> = harborDraft, own: Partial<Native> = {}) {
  const native = await openForTest(own);
  const id = await arrange(native);
  render(<InvoiceScreen id={id} />);
  await screen.findByRole("heading", { level: 1 });
  const row = async () => (await native.store.read((tx) => tx.select().from(invoices).where(eq(invoices.id, id))))[0]!;
  return { native, id, row, user: userEvent.setup() };
}

const headline = () => screen.getByRole("heading", { level: 1 }).textContent;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string | RegExp) => expect(screen.queryByRole("button", { name })).toBeNull();
const page = () => document.body.textContent ?? "";
/** Drawing a PDF takes a while on a busy computer. */
const sees = (words: string) => waitFor(() => expect(page()).toContain(words), { timeout: 4_000 });

test("a draft shows the three steps, and only the PDF can be done yet", async () => {
  await show();
  for (const name of ["Save it as a PDF", "Email it", "When the money arrives"]) {
    expect(screen.getByRole("heading", { name })).toBeTruthy();
  }
  expect(page()).toContain("It gets number 1042 and today’s date, and everything on it counts as billed.");
  expect(page()).toContain("Once it has been sent, you can mark it paid here.");
  expect(button("Save the PDF")).toBeTruthy();
  expect(button("Change the lines")).toBeTruthy();
  for (const name of ["Write the email", "Mark it paid", "Cancel this invoice"]) noButton(name);
});

test("the steps are put away while the lines are being changed, so nothing typed is left off the PDF", async () => {
  const { user } = await show();
  await user.click(button("Change the lines"));
  noButton("Save the PDF");
});

test("saving the PDF gives the draft its number, saves the file and says where", async () => {
  const { native, row, user } = await show();
  await user.click(button("Save the PDF"));
  await sees("Saved to /Downloads/Invoice 1042 Harbor Dental.pdf");
  expect((await row()).number).toBe(1042);
  const [name, bytes] = vi.mocked(native.saveFile).mock.calls[0]!;
  expect(name).toBe("Invoice 1042 Harbor Dental.pdf");
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
});

test("saving again saves the same invoice with the same number", async () => {
  const { native, row, user } = await show();
  await user.click(button("Save the PDF"));
  await sees("Saved to");
  await user.click(button("Save the PDF"));
  await waitFor(() => expect(native.saveFile).toHaveBeenCalledTimes(2));
  expect(vi.mocked(native.saveFile).mock.calls[1]![0]).toBe("Invoice 1042 Harbor Dental.pdf");
  expect((await row()).number).toBe(1042);
  const [next] = await native.store.read((tx) => tx.select().from(business));
  expect(next!.nextInvoice).toBe(1043);
});

test("a file that can't be drawn leaves the draft with no number", async () => {
  const { native, row, user } = await show(async (native) => {
    const id = await harborDraft(native);
    await native.store.write((tx) => tx.update(invoices).set({ note: "Thanks 漢" }).where(eq(invoices.id, id)));
    return id;
  });
  await user.click(button("Save the PDF"));
  expect((await screen.findByRole("alert")).textContent).toContain("can't draw “漢”");
  expect((await row()).number).toBeNull();
  expect(native.saveFile).not.toHaveBeenCalled();
});

test("a file that can't be saved says the invoice has its number and to press again", async () => {
  vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
  const saveFile = vi.fn(async () => Promise.reject(new Error("The file didn't save: denied")));
  const { row, user } = await show(harborDraft, { saveFile });
  await user.click(button("Save the PDF"));
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Invoice 1042 has its number, but the PDF didn't save. Press Save the PDF to try again.",
  );
  expect((await row()).number).toBe(1042);
});

test("writing the email opens it, remembers when, and reminds to add the PDF", async () => {
  const { native, row, user } = await show(issued);
  await user.click(button("Write the email"));
  await sees("Add the PDF to it before you send it.");
  await sees("You last wrote it on Dec 9, 2026.");
  const address = vi.mocked(native.openLink).mock.calls[0]![0];
  expect(address).toContain("mailto:accounts@harbordental.example?subject=Invoice%201042");
  expect(address).not.toContain("1234");
  expect((await row()).emailedAt).toEqual(SAMPLE_NOW);
});

test("a client without an email still gets the email, and the page says so", async () => {
  const { native, user } = await show(async (native) => {
    await native.store.write((tx) => tx.update(clients).set({ email: "" }).where(eq(clients.name, "Harbor Dental")));
    return issued(native);
  });
  expect(page()).toContain("Harbor Dental has no email address here, so fill in To yourself.");
  await user.click(button("Write the email"));
  await waitFor(() => expect(native.openLink).toHaveBeenCalled());
  expect(vi.mocked(native.openLink).mock.calls[0]![0]).toMatch(/^mailto:\?subject=/);
});

test("an email that doesn't open is not remembered as written", async () => {
  vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
  const openLink = vi.fn(async () => Promise.reject(new Error("no mail app")));
  const { row, user } = await show(issued, { openLink });
  await user.click(button("Write the email"));
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Your email didn't open. Write to accounts@harbordental.example yourself and add the PDF.",
  );
  expect((await row()).emailedAt).toBeNull();
});

async function payDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(button("Mark it paid"));
  return within(screen.getByRole("dialog"));
}

test("mark it paid is filled in with today and what is left, and a part payment leaves the rest owed", async () => {
  const { user } = await show(issued);
  const dialog = await payDialog(user);
  expect(dialog.getByLabelText<HTMLInputElement>("Day it arrived").value).toBe("2026-12-09");
  const amount = dialog.getByLabelText<HTMLInputElement>("Amount");
  expect(amount.value).toBe("2340");
  await user.clear(amount);
  await user.type(amount, "1000");
  await user.click(dialog.getByRole("button", { name: "Save payment" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await sees("Left to pay$1,340");
  expect((await payDialog(user)).getByLabelText<HTMLInputElement>("Amount").value).toBe("1340");
});

test("paying all of it says it is paid", async () => {
  const { user } = await show(issued);
  await user.click((await payDialog(user)).getByRole("button", { name: "Save payment" }));
  await waitFor(() => expect(headline()).toContain("paid December 9."));
  noButton("Mark it paid");
});

test.each([
  ["0", "Enter the amount that arrived, such as 250 or 99.50."],
  ["9000", "That is more than is left to pay on this invoice."],
])("a payment of %s is refused and says why", async (typed, why) => {
  const { native, user } = await show(issued);
  const dialog = await payDialog(user);
  await user.clear(dialog.getByLabelText("Amount"));
  await user.type(dialog.getByLabelText("Amount"), typed);
  await user.click(dialog.getByRole("button", { name: "Save payment" }));
  expect((await dialog.findByRole("alert")).textContent).toBe(why);
  const paid = await native.store.read((tx) => tx.select().from(payments).where(eq(payments.createdAt, SAMPLE_NOW)));
  expect(paid).toHaveLength(0);
});

test("each payment can be taken off, and an invoice with one can't be canceled", async () => {
  const { user } = await show(issued);
  const dialog = await payDialog(user);
  await user.clear(dialog.getByLabelText("Amount"));
  await user.type(dialog.getByLabelText("Amount"), "1000");
  await user.click(dialog.getByRole("button", { name: "Save payment" }));
  await sees("$1,000 on Dec 9, 2026");
  noButton("Cancel this invoice");
  await user.click(button("Take it off: $1,000 on Dec 9, 2026"));
  await waitFor(() => noButton(/^Take it off/));
  expect(page()).not.toContain("Left to pay");
  expect(button("Cancel this invoice")).toBeTruthy();
});

test("canceling asks once more, says what it means, and keeps the number used", async () => {
  const { row, user } = await show(issued);
  await user.click(button("Cancel this invoice"));
  const dialog = within(screen.getByRole("dialog"));
  expect(screen.getByRole("dialog").textContent).toContain(
    "Its hours, expenses, fixed prices and repeating bills can be billed again. " +
      "Lines you added yourself don’t come back, and number 1042 stays used.",
  );
  await user.click(dialog.getByRole("button", { name: "Keep it" }));
  expect((await row()).voidedAt).toBeNull();
  await user.click(button("Cancel this invoice"));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel the invoice" }));
  await waitFor(() => expect(headline()).toContain("canceled."));
  for (const name of ["Save the PDF", "Write the email", "Mark it paid", "Cancel this invoice"]) noButton(name);
  expect((await row()).number).toBe(1042);
});

/** The accepted estimate in the sample, with half its price billed as a deposit on a numbered invoice. */
const sentDeposit = (native: Native, then: (tx: Tx, me: Me, deposit: string, project: string) => Promise<string>) =>
  native.store.write(async (tx) => {
    const me = await meOf(tx);
    const [estimate] = await tx.select().from(estimates).where(eq(estimates.title, "New website"));
    const project = await startProject(tx, me, estimate!.id, { name: "Website", bills: "price" }, SAMPLE_NOW);
    const deposit = await billDeposit(tx, me, estimate!.id, 137_500, SAMPLE_NOW);
    await issueInvoice(tx, me, deposit, SAMPLE_NOW);
    return then(tx, me, deposit, project);
  });

test("canceling a deposit says that the draft stops taking it off", async () => {
  const { user } = await show((native) =>
    sentDeposit(native, async (tx, me, deposit, project) => {
      await billPrice(tx, me, project);
      return deposit;
    }),
  );
  await user.click(button("Cancel this invoice"));
  expect(screen.getByRole("dialog").textContent).toContain(
    "Your draft takes off the deposit billed here. That line goes from the draft too.",
  );
});

test("a draft says when the deposit has to be taken off by hand", async () => {
  await show((native) =>
    sentDeposit(native, async (tx, me, deposit, project) => {
      await creditInvoice(tx, me, deposit, { netCents: 10_000, reason: "Less" }, SAMPLE_NOW);
      return billPrice(tx, me, project);
    }),
  );
  expect(page()).toContain("The deposit on invoice 1042 has a credit, so it isn’t taken off here.");
});

test("a draft by the hour says that the deposit and the tax that were agreed aren't on it", async () => {
  await show((native) =>
    native.store.write(async (tx) => {
      const me = await meOf(tx);
      const [old] = await tx.select().from(estimates).where(eq(estimates.title, "New website"));
      const lines = [
        { description: "Design", minutes: 600, rateCents: 10_000 },
        { description: "Photos", amountCents: 20_000 },
      ];
      const typed = { id: null, clientId: old!.clientId, title: "Shop", validUntil: null, note: "", lines };
      const id = await saveEstimate(tx, me, { ...typed, taxBasisPoints: 825 }, SAMPLE_NOW);
      await issueEstimate(tx, me, id, SAMPLE_NOW);
      await answerEstimate(tx, id, "accepted", SAMPLE_NOW);
      const deposit = await billDeposit(tx, me, id, 50_000, SAMPLE_NOW);
      await issueInvoice(tx, me, deposit, SAMPLE_NOW);
      await startProject(tx, me, id, { name: "Shop", bills: "hours" }, SAMPLE_NOW);
      const draft = await draftInvoice(tx, me, old!.clientId);
      await updateDraft(tx, draft, { termsDays: 14, discountCents: 0, taxBasisPoints: 0, note: "" });
      return draft;
    }),
  );
  expect(page()).toMatch(
    /The deposit on invoice \d+ isn’t taken off yet\. If this is the last bill for estimate \d+, open that estimate/,
  );
  expect(page()).toMatch(/Estimate \d+ was agreed with tax at 8\.25%, and this draft has another tax or none\./);
});

test("a paid invoice can still be saved and emailed", async () => {
  await show(numbered(1039));
  expect(button("Save the PDF")).toBeTruthy();
  expect(button("Write the email")).toBeTruthy();
  noButton("Mark it paid");
  noButton("Cancel this invoice");
});
