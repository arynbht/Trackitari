import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { atWork, ME, only, toldWhy } from "../../test/at-work";
import { billPrice, draftInvoice, saveLine, updateDraft } from "./drafts";
import { sheetOf } from "./invoice-sheet";
import { addPayment, cancelInvoice, issueInvoice, listInvoices, noteEmailed, removePayment } from "./invoices";
import { bank, business, clients, invoices, projects, timeEntries } from "./schema";

const NOW = new Date("2026-12-31T12:00:00Z");
const TODAY = "2026-12-31";

let work: Awaited<ReturnType<typeof atWork>>;
beforeEach(async () => {
  work = await atWork();
  await setBusiness({ name: "Pike Software", person: "Sam Pike", address: "18 Example Street", nextInvoice: 1042 });
  await setClient({ address: "4 Sample Road", color: "sky" });
  await setBank({
    country: "US",
    accountName: "Pike Software",
    bankName: "First Example Bank",
    bankCode: "000000000",
    accountNumber: "00001234",
    extra: "Thank you.",
  });
});

const setBusiness = (set: Partial<typeof business.$inferInsert>) => work.run((tx) => tx.update(business).set(set));
const setClient = (set: Partial<typeof clients.$inferInsert>) =>
  work.run((tx) => tx.update(clients).set(set).where(eq(clients.id, work.clientId)));
const setBank = (set: Partial<typeof bank.$inferInsert>) => work.run((tx) => tx.update(bank).set(set));
const draft = (clientId = work.clientId) => work.run((tx) => draftInvoice(tx, ME, clientId));
const issue = (id: string, now = NOW, me = ME) => work.run((tx) => issueInvoice(tx, me, id, now));
const sheet = (id: string, now = NOW) => work.run((tx) => sheetOf(tx, ME, id, now));
const list = (today = TODAY, clientId?: string) => work.run((tx) => listInvoices(tx, today, clientId));
const pay = (id: string, amountCents: number, receivedOn = TODAY, note = "") =>
  work.run((tx) => addPayment(tx, ME, id, { amountCents, receivedOn, note }, NOW));
const cancel = (id: string) => work.run((tx) => cancelInvoice(tx, id, NOW));
const nextNumber = async () => only(await work.run((tx) => tx.select().from(business))).nextInvoice;

const invoiced = async () => {
  await work.log(1, { note: "Site" });
  const id = await draft();
  await issue(id);
  return id;
};

const otherClient = (name: string) =>
  work.run(async (tx) => {
    const client = only(await tx.insert(clients).values({ name, rateCents: 10_000 }).returning());
    const project = only(await tx.insert(projects).values({ clientId: client.id, name: "Shop" }).returning());
    return { clientId: client.id, projectId: project.id };
  });

describe("giving an invoice its number", () => {
  it("takes the next number, moves it on and dates it today where the person is", async () => {
    await work.log(1);
    const id = await draft();
    const auckland = { ...ME, timezone: "Pacific/Auckland" };
    expect(await issue(id, NOW, auckland)).toBe(1042);
    expect(await nextNumber()).toBe(1043);
    expect(await sheet(id)).toMatchObject({ number: 1042, issueDate: "2027-01-01", dueDate: "2027-01-31" });
  });

  it("does nothing the second time, and gives the same number", async () => {
    const id = await invoiced();
    const first = await sheet(id);
    await setBusiness({ name: "Renamed" });
    expect(await issue(id, new Date("2027-02-01T12:00:00Z"))).toBe(1042);
    expect(await nextNumber()).toBe(1043);
    expect(await sheet(id)).toEqual(first);
  });

  it("is refused until there is a business or a person to be from", async () => {
    await work.log(1);
    const id = await draft();
    await setBusiness({ name: "  ", person: "" });
    expect(await toldWhy(issue(id))).toBe("Say who the invoice is from in Settings first.");
    expect(await nextNumber()).toBe(1042);
    expect((await sheet(id))?.state).toBe("draft");
  });

  it("is from the person when the business has no name", async () => {
    await setBusiness({ name: "" });
    const id = await invoiced();
    expect((await sheet(id))?.from.name).toBe("Sam Pike");
  });

  it("is refused when it comes to nothing, without quoting the account number", async () => {
    const id = await work.run((tx) => draftInvoice(tx, ME, work.clientId, { emptyIsFine: true }));
    const error: unknown = await issue(id).catch((thrown: unknown) => thrown);
    if (!(error instanceof Error)) throw new Error("Expected it to be refused");
    expect(await toldWhy(Promise.reject(error))).toMatch(/comes to nothing/);
    expect(`${error.message} ${String(error.cause)}`).not.toMatch(/0000\s?1234/);
    expect(await nextNumber()).toBe(1042);
  });

  it("is refused for an invoice that isn't there", async () => {
    expect(await toldWhy(issue("gone"))).toBe("That invoice isn't there.");
  });
});

describe("the paper", () => {
  it("is nothing for an invoice that isn't there", async () => {
    expect(await sheet("gone")).toBeNull();
  });

  it("shows a draft as it would be if it were sent now", async () => {
    await work.log(1, { note: "Site" });
    const id = await draft();
    expect(await sheet(id)).toMatchObject({
      state: "draft",
      clientId: work.clientId,
      number: 1042,
      issueDate: TODAY,
      dueDate: "2027-01-30",
      from: { name: "Pike Software", address: "18 Example Street" },
      to: { name: "Harbor", address: "4 Sample Road" },
      currency: "USD",
      payTo: [
        ["Account name", "Pike Software"],
        ["Bank", "First Example Bank"],
        ["Routing number", "000 000 000"],
        ["Account number", "0000 1234"],
      ],
      payNote: "Thank you.",
    });
    await setClient({ name: "Harbor Dental" });
    await setBusiness({ nextInvoice: 2000 });
    expect(await sheet(id)).toMatchObject({ number: 2000, to: { name: "Harbor Dental" } });
    expect(await nextNumber()).toBe(2000);
  });

  it("keeps an issued invoice as it was sent, whatever changes later", async () => {
    const id = await invoiced();
    const sent = await sheet(id);
    await setBusiness({ name: "Renamed", address: "Elsewhere", nextInvoice: 5000 });
    await setClient({ name: "Marsh", address: "" });
    await setBank({ accountNumber: "99999999", extra: "" });
    await work.run((tx) => tx.update(projects).set({ name: "Shop" }));
    expect(await sheet(id, new Date("2027-01-02T12:00:00Z"))).toEqual(sent);
  });

  it("groups lines by project, in date order, with the person's own lines last", async () => {
    const shop = await work.run(async (tx) =>
      only(await tx.insert(projects).values({ clientId: work.clientId, name: "App" }).returning()),
    );
    await work.log(1, { note: "Second", workDate: "2026-12-10" });
    const id = await draft();
    await work.run((tx) => saveLine(tx, id, { description: "Domain name", amountCents: 1_500 }));
    await work.log(2, { note: "Screens", projectId: shop.id });
    await work.log(1, { note: "First", workDate: "2026-12-08" });
    await draft();
    const paper = await sheet(id);
    expect(
      paper?.groups.map((group) => [group.heading, group.amountCents, group.lines.map((line) => line.description)]),
    ).toEqual([
      ["App", 20_000, ["Screens"]],
      ["Project", 20_000, ["First", "Second"]],
      ["", 1_500, ["Domain name"]],
    ]);
    expect(paper?.groups[0]?.lines[0]).toMatchObject({ workDate: "2026-12-09", minutes: 120, rateCents: 10_000 });
  });

  it("adds up the discount, tax, payments and what is left", async () => {
    await work.log(1);
    const id = await draft();
    await work.run((tx) =>
      updateDraft(tx, id, { termsDays: 14, discountCents: 1_000, taxBasisPoints: 825, note: "For December" }),
    );
    await issue(id);
    await pay(id, 4_000, "2026-12-31", "First part");
    expect(await sheet(id)).toMatchObject({
      termsDays: 14,
      dueDate: "2027-01-14",
      note: "For December",
      subtotalCents: 10_000,
      discountCents: 1_000,
      taxBasisPoints: 825,
      taxCents: 743,
      totalCents: 9_743,
      payments: [{ amountCents: 4_000, receivedOn: "2026-12-31", note: "First part" }],
      balanceCents: 5_743,
    });
  });
});

describe("the list of invoices", () => {
  it("puts drafts first, then the newest number first, with what each one comes to", async () => {
    const first = await invoiced();
    const marsh = await otherClient("Marsh");
    await work.log(2, { projectId: marsh.projectId });
    const second = await draft(marsh.clientId);
    await issue(second);
    await work.log(3);
    const open = await draft();
    expect((await list()).map((row) => row.id)).toEqual([open, second, first]);
    expect((await list())[0]).toEqual({
      id: open,
      number: null,
      printedNumber: null,
      client: { id: work.clientId, name: "Harbor", color: "sky" },
      issueDate: null,
      dueDate: null,
      paidOn: null,
      totalCents: 30_000,
      paidCents: 0,
      creditedCents: 0,
      balanceCents: 30_000,
      currency: "USD",
      state: "draft",
      emailed: false,
    });
    expect((await list(TODAY, marsh.clientId)).map((row) => row.id)).toEqual([second]);
  });

  it("says when each one is late, paid, emailed or canceled", async () => {
    const id = await invoiced();
    expect(only(await list("2027-01-31"))).toMatchObject({
      number: 1042,
      issueDate: TODAY,
      dueDate: "2027-01-30",
      state: "late",
      emailed: false,
    });
    await work.run((tx) => noteEmailed(tx, id, NOW));
    await pay(id, 4_000, "2026-12-20");
    await pay(id, 6_000, "2026-12-31");
    expect(only(await list())).toMatchObject({
      state: "paid",
      paidOn: "2026-12-31",
      paidCents: 10_000,
      balanceCents: 0,
      emailed: true,
    });
  });
});

describe("money that arrived", () => {
  it("can't be from a day that hasn't come", async () => {
    const id = await invoiced();
    expect(await toldWhy(pay(id, 100, "2027-01-01"))).toBe("Choose today or an earlier day.");
    expect(only(await list()).paidCents).toBe(0);
  });

  it("can't be more than is left", async () => {
    const id = await invoiced();
    await pay(id, 9_000);
    expect(await toldWhy(pay(id, 1_001))).toMatch(/more than is left/);
    expect(only(await list()).balanceCents).toBe(1_000);
  });

  it("can be taken off again, from its own invoice only", async () => {
    const id = await invoiced();
    await pay(id, 4_000);
    const payment = (await sheet(id))?.payments[0]?.id ?? "";
    const remove = (invoiceId: string) => work.run((tx) => removePayment(tx, invoiceId, payment));
    expect(await toldWhy(remove("another"))).toBe("That payment isn't there.");
    await remove(id);
    expect((await sheet(id))?.payments).toEqual([]);
    expect(only(await list())).toMatchObject({ balanceCents: 10_000, state: "due" });
  });
});

describe("canceling and emailing", () => {
  it("cancels an invoice, and its hours can go on a new draft", async () => {
    const id = await invoiced();
    await cancel(id);
    expect((await sheet(id))?.state).toBe("canceled");
    const again = await draft();
    expect(again).not.toBe(id);
    expect((await sheet(again))?.totalCents).toBe(10_000);
    expect(await work.run((tx) => tx.select().from(timeEntries))).toHaveLength(1);
  });

  it("only cancels an invoice that has its number", async () => {
    await work.log(1);
    const id = await draft();
    expect(await toldWhy(cancel(id))).toBe("Only an invoice with its number can be canceled.");
    expect(only(await work.run((tx) => tx.select().from(invoices))).voidedAt).toBeNull();
  });

  it("remembers when the email was opened", async () => {
    const id = await invoiced();
    await work.run((tx) => noteEmailed(tx, id, NOW));
    expect((await sheet(id))?.emailedAt).toEqual(NOW);
    expect(await toldWhy(work.run((tx) => noteEmailed(tx, "gone", NOW)))).toBe("That invoice isn't there.");
  });

  it("bills a fixed price on an issued invoice like any other line", async () => {
    const priced = await work.run(async (tx) =>
      only(
        await tx
          .insert(projects)
          .values({ clientId: work.clientId, name: "Order form", fixedCents: 180_000, billable: false })
          .returning(),
      ),
    );
    const id = await work.run((tx) => billPrice(tx, ME, priced.id));
    await issue(id);
    expect((await sheet(id))?.groups).toMatchObject([{ heading: "Order form", amountCents: 180_000 }]);
  });
});
