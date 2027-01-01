import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { atWork, ME, only, toldWhy } from "../../test/at-work";
import { saveNextInvoice } from "./bank";
import {
  cancelCredit,
  creditInvoice,
  creditSheetOf,
  giveBack,
  listCredits,
  noteCreditEmailed,
  removeGivenBack,
  type CreditInput,
} from "./credits";
import { draftInvoice, saveLine, updateDraft } from "./drafts";
import { sheetOf } from "./invoice-sheet";
import { addPayment, cancelInvoice, issueInvoice, listInvoices, removePayment } from "./invoices";
import { business, credits, givenBack, invoices, payments } from "./schema";
import { saveSettings } from "./settings";

const NOW = new Date("2026-12-31T12:00:00Z");
const TODAY = "2026-12-31";

let work: Awaited<ReturnType<typeof atWork>>;
let invoice = "";
beforeEach(async () => {
  work = await atWork();
  await work.run((tx) => saveSettings(tx, { name: "Pike Software", nextInvoice: 1042 }));
  await work.log(1);
  invoice = await work.run((tx) => draftInvoice(tx, ME, work.clientId));
});

const issue = (id = invoice) => work.run((tx) => issueInvoice(tx, ME, id, NOW));
const taxed = (taxBasisPoints: number, discountCents = 0) =>
  work.run((tx) => updateDraft(tx, invoice, { termsDays: 14, discountCents, taxBasisPoints, note: "" }));
const credit = (netCents: CreditInput["netCents"], reason = "Two hours too many") =>
  work.run((tx) => creditInvoice(tx, ME, invoice, { netCents, reason }, NOW));
const cancel = (id: string) => work.run((tx) => cancelCredit(tx, id, NOW));
const pay = (amountCents: number) =>
  work.run((tx) => addPayment(tx, ME, invoice, { amountCents, receivedOn: TODAY, note: "" }, NOW));
const back = (amountCents: number, givenOn = TODAY) =>
  work.run((tx) => giveBack(tx, ME, invoice, { amountCents, givenOn, method: "bank", note: "" }, NOW));
const row = async () => only(await work.run((tx) => listInvoices(tx, TODAY)));
const sheet = async () => (await work.run((tx) => sheetOf(tx, ME, invoice, NOW)))!;

describe("a credit", () => {
  beforeEach(async () => void (await issue()));

  it("takes its amount off what is owed, and gets the next number", async () => {
    const id = await credit(4_000);
    expect(await row()).toMatchObject({ state: "due", totalCents: 10_000, creditedCents: 4_000, balanceCents: 6_000 });
    expect((await sheet()).credits).toEqual([{ id, printedNumber: "1043", totalCents: 4_000 }]);
    expect(only(await work.run((tx) => tx.select().from(business))).nextInvoice).toBe(1044);
    expect(await work.run(listCredits)).toEqual([
      {
        id,
        printedNumber: "1043",
        client: { id: work.clientId, name: "Harbor" },
        creditFor: "1042",
        totalCents: 4_000,
        currency: "USD",
        canceled: false,
      },
    ]);
  });

  it("is a paper of its own, from and to whoever the invoice was", async () => {
    const id = await credit(4_000);
    await work.run((tx) => saveSettings(tx, { name: "Renamed" }));
    await work.run((tx) => noteCreditEmailed(tx, id, NOW));
    expect(await work.run((tx) => creditSheetOf(tx, id))).toMatchObject({
      printedNumber: "1043",
      creditFor: { id: invoice, printedNumber: "1042" },
      issueDate: TODAY,
      from: { name: "Pike Software" },
      to: { name: "Harbor" },
      groups: [{ lines: [{ description: "Two hours too many", amountCents: 4_000 }] }],
      totalCents: 4_000,
      emailedAt: NOW,
    });
    expect(await work.run((tx) => creditSheetOf(tx, "gone"))).toBeNull();
  });

  it("for all of it leaves nothing owed, and the invoice isn't called paid", async () => {
    await credit(null);
    expect(await row()).toMatchObject({ state: "credited", balanceCents: 0, paidCents: 0 });
    expect(await toldWhy(credit(null))).toBe("All of this invoice has been credited already.");
    expect(await toldWhy(pay(1))).toMatch(/more than is left/);
  });

  it("is never for more than is left to credit", async () => {
    await credit(4_000);
    expect(await toldWhy(credit(6_001))).toBe("Only $60 is left to credit.");
    await credit(6_000);
    expect((await row()).state).toBe("credited");
  });

  it("can be canceled, which puts the amount back and keeps its number used", async () => {
    const id = await credit(4_000);
    await cancel(id);
    expect(await row()).toMatchObject({ creditedCents: 0, balanceCents: 10_000, state: "due" });
    expect((await sheet()).credits).toEqual([]);
    expect(only(await work.run(listCredits)).canceled).toBe(true);
    expect(await toldWhy(work.run((tx) => saveNextInvoice(tx, 1043)))).toBe(
      "Invoice 1043 is used already, so enter 1044 or higher.",
    );
    expect(await toldWhy(cancel("gone"))).toBe("That credit isn't there.");
  });

  it("can only be for an invoice that stands", async () => {
    await work.log(1);
    const draft = await work.run((tx) => draftInvoice(tx, ME, work.clientId));
    const on = (id: string) => work.run((tx) => creditInvoice(tx, ME, id, { netCents: 1, reason: "No" }, NOW));
    expect(await toldWhy(on(draft))).toBe("This is still a draft, so change it instead.");
    expect(await toldWhy(on("gone"))).toBe("That invoice isn't there.");
    await work.run((tx) => cancelInvoice(tx, invoice, NOW));
    expect(await toldWhy(on(invoice))).toBe("This invoice is canceled, so there is nothing to take off it.");
  });
});

describe("a credit and tax", () => {
  it.each([825, 333, 1900, 1])("in parts at %i, they end at nothing owed", async (basisPoints) => {
    await taxed(basisPoints, 333);
    await issue();
    const { totalCents } = await row();
    for (const part of [3_333, 1, 2_999]) await credit(part);
    const middle = await row();
    expect(middle.balanceCents).toBe(totalCents - middle.creditedCents);
    await credit(null);
    expect(await row()).toMatchObject({ creditedCents: totalCents, balanceCents: 0, state: "credited" });
  });

  it("says that the amount left is before tax", async () => {
    await taxed(1_000);
    await issue();
    expect(await toldWhy(credit(10_001))).toBe("Only $100 before tax is left to credit.");
    await credit(5_000);
    expect(await row()).toMatchObject({ creditedCents: 5_500, balanceCents: 5_500 });
  });

  it("still ends at nothing owed when one in the middle is canceled", async () => {
    await taxed(333);
    await issue();
    await credit(3_333);
    await cancel(await credit(3_335));
    await credit(null);
    expect((await row()).balanceCents).toBe(0);
  });
});

describe("money given back", () => {
  beforeEach(async () => void (await issue()));

  it("is only what was paid over what is owed", async () => {
    await pay(10_000);
    expect(await toldWhy(back(1))).toBe("That is more than this client paid over what they owe.");
    await credit(3_000);
    expect(await row()).toMatchObject({ state: "paid", balanceCents: -3_000 });
    expect(await toldWhy(back(3_001))).toMatch(/more than this client paid/);
    expect(await toldWhy(back(1_000, "2027-01-01"))).toBe("Choose today or an earlier day.");
    await back(1_000);
    expect(await toldWhy(back(2_001))).toMatch(/more than this client paid/);
    await back(2_000);
    expect(await row()).toMatchObject({ state: "paid", paidCents: 7_000, balanceCents: 0 });
    expect((await sheet()).payments.map((payment) => payment.amountCents)).toEqual([10_000, -1_000, -2_000]);
  });

  it("is taken off before what it was given back for", async () => {
    await pay(6_000);
    await pay(4_000);
    const id = await credit(3_000);
    await back(3_000);
    const [first, second, gone] = (await sheet()).payments.map((payment) => payment.id);
    for (const payment of [first!, second!]) {
      expect(await toldWhy(work.run((tx) => removePayment(tx, invoice, payment)))).toMatch(/was given back/);
    }
    expect(await toldWhy(cancel(id))).toBe("Money was given back for this credit. Take that off before you cancel it.");
    expect(await toldWhy(work.run((tx) => removeGivenBack(tx, "another", gone!)))).toBe("That isn't there.");
    await work.run((tx) => removeGivenBack(tx, invoice, gone!));
    await cancel(id);
    await work.run((tx) => removePayment(tx, invoice, first!));
    expect((await row()).balanceCents).toBe(6_000);
  });

  it("doesn't hold on to a payment or a credit it doesn't need", async () => {
    await pay(10_000);
    const spare = await credit(2_000);
    await credit(5_000);
    await back(5_000);
    await cancel(spare);
    expect(await row()).toMatchObject({ balanceCents: 0, state: "paid" });
  });
});

describe("the data file itself refuses", () => {
  beforeEach(async () => {
    await taxed(1_000);
    await issue();
  });
  const raw = (set: Partial<typeof credits.$inferInsert> = {}) =>
    work.run((tx) =>
      tx
        .insert(credits)
        .values({
          invoiceId: invoice,
          number: 1043,
          issueDate: TODAY,
          netCents: 5_000,
          taxCents: 500,
          reason: "x",
          ...set,
        })
        .returning(),
    );

  it("a credit with more than is left, or the wrong tax, or on a draft or a canceled invoice", async () => {
    for (const set of [
      { netCents: 10_001, taxCents: 1_000 },
      { netCents: 5_000, taxCents: 501 },
      { netCents: 5_000, taxCents: 499 },
      { netCents: 10_000, taxCents: 0 },
      { voidedAt: NOW },
      { invoiceId: "gone" },
    ]) {
      expect(await toldWhy(raw(set))).toMatch(/more than is left to credit/);
    }
    await expect(raw({ netCents: 0, taxCents: 0 })).rejects.toThrow();
    await expect(raw({ netCents: -100, taxCents: -10 })).rejects.toThrow();
    await work.log(1);
    const draft = await work.run((tx) => draftInvoice(tx, ME, work.clientId));
    expect(await toldWhy(raw({ invoiceId: draft }))).toMatch(/more than is left/);
    await work.run((tx) => cancelInvoice(tx, invoice, NOW));
    expect(await toldWhy(raw())).toMatch(/more than is left/);
  });

  it("a number that an invoice or another credit has", async () => {
    expect(await toldWhy(raw({ number: 1042 }))).toMatch(/used already/);
    await raw();
    expect(await toldWhy(raw())).toMatch(/already exists/);
    await work.log(1);
    await work.run((tx) => draftInvoice(tx, ME, work.clientId));
    await work.run((tx) => saveSettings(tx, { nextInvoice: 1043 }));
    const next = only(
      await work
        .run((tx) => tx.select().from(invoices).where(eq(invoices.clientId, work.clientId)))
        .then((rows) => rows.filter((one) => one.number === null)),
    );
    expect(await toldWhy(issue(next.id))).toMatch(/used already/);
  });

  it("any change to a credit, or its removal", async () => {
    await raw();
    for (const set of [
      { netCents: 1 },
      { reason: "y" },
      { number: 7 },
      { printedNumber: "7" },
      { printedNumber: null },
      { issueDate: "2026-01-01" },
    ]) {
      expect(await toldWhy(work.run((tx) => tx.update(credits).set(set)))).toMatch(
        /has its number, so it can't change/,
      );
    }
    expect(await toldWhy(work.run((tx) => tx.delete(credits)))).toMatch(/has its number, so it stays/);
    await work.run((tx) => tx.update(credits).set({ voidedAt: NOW }));
    expect(await toldWhy(work.run((tx) => tx.update(credits).set({ voidedAt: null })))).toMatch(/for good/);
  });

  it("canceling an invoice with a credit, until the credit is canceled", async () => {
    await raw();
    const stop = () => work.run((tx) => cancelInvoice(tx, invoice, NOW));
    expect(await toldWhy(stop())).toMatch(/Cancel the credit before/);
    await work.run((tx) => tx.update(credits).set({ voidedAt: NOW }));
    await stop();
    expect((await row()).state).toBe("canceled");
  });

  it("changing money that was given back, or a payment", async () => {
    await pay(11_000);
    await raw();
    await back(5_500);
    for (const change of [
      work.run((tx) => tx.update(givenBack).set({ amountCents: 1 })),
      work.run((tx) => tx.update(payments).set({ method: "cash" })),
    ]) {
      expect(await toldWhy(change)).toMatch(/and add it again/);
    }
    await expect(
      work.run((tx) => tx.insert(givenBack).values({ invoiceId: invoice, amountCents: 1, givenOn: TODAY })),
    ).rejects.toThrow();
  });
});

describe("the printed number", () => {
  const style = (invoicePrefix: string, invoiceDigits: number, nextInvoice = 42) =>
    work.run((tx) => saveSettings(tx, { invoicePrefix, invoiceDigits, nextInvoice }));

  it("has what goes before it and its zeros, the same on a draft as once it is given", async () => {
    await style("INV-", 4);
    expect((await sheet()).printedNumber).toBe("INV-0042");
    await issue();
    expect(await row()).toMatchObject({ number: 42, printedNumber: "INV-0042" });
    await credit(1_000);
    expect(only((await sheet()).credits).printedNumber).toBe("INV-0043");
  });

  it("never changes once it is given", async () => {
    await issue();
    await style("INV-", 4);
    expect((await sheet()).printedNumber).toBe("1042");
    for (const printedNumber of ["INV-1042", null]) {
      const change = work.run((tx) => tx.update(invoices).set({ printedNumber }));
      expect(await toldWhy(change)).toMatch(/has its number/);
    }
  });

  it("is never the same on two papers, however it came about", async () => {
    await style("A1", 0, 1);
    await issue();
    await style("A", 0, 11);
    expect(await toldWhy(credit(1_000))).toMatch(/used already. Change the next number or what goes before it/);
    await work.log(1);
    const next = await work.run((tx) => draftInvoice(tx, ME, work.clientId));
    expect(await toldWhy(issue(next))).toMatch(/already/);
  });

  it("isn't on a draft, and takes only signs that can be printed", async () => {
    expect(await toldWhy(work.run((tx) => tx.update(invoices).set({ printedNumber: "7" })))).toMatch(/no number yet/);
    await expect(style("漢", 0)).rejects.toThrow();
    await expect(style("", 10)).rejects.toThrow();
  });
});

it("remembers how money came, and takes a bank transfer when nothing is said", async () => {
  await work.run((tx) => saveLine(tx, invoice, { description: "Extra", amountCents: 100 }));
  await issue();
  await pay(5_000);
  await work.run((tx) =>
    addPayment(tx, ME, invoice, { amountCents: 5_100, receivedOn: TODAY, note: "Number 12", method: "check" }, NOW),
  );
  expect((await sheet()).payments.map(({ method, note }) => [method, note])).toEqual([
    ["bank", ""],
    ["check", "Number 12"],
  ]);
});
