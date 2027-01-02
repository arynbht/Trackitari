import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { ownerOf, refusal, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { invoiceLines, invoices, timeEntries } from "@/db/schema";
import { newClientLink } from "./client-links";
import { invoiceForClient, invoiceForMember, linkOwner } from "./document";
import * as billing from "./invoices";
import { creditInvoice, type CreditInput } from "./invoices-credits";
import { invoicePdf } from "./invoice-pdf";
import { recordGivenBack, recordPayment } from "./payments";
import { hashToken } from "./tokens";
import { lateInvoices, unbilledByClient } from "./unbilled";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  vi.stubEnv("APP_URL", "https://time.example");
  d = await testDatabase();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await d.close();
});

const NOW = new Date("2026-12-09T18:47:00Z");
const TODAY = "2026-12-09";

/** A sent invoice for 2:00 at $100 with 5.5% tax, so $211. */
async function setUp(taxBasisPoints = 550) {
  const ws = await d.workspace();
  const member = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  await run((tx) =>
    tx.insert(timeEntries).values({
      workspaceId: ws.id,
      userId: ws.owner,
      projectId: ws.projectId,
      source: "typed",
      workDate: "2026-12-01",
      minutes: 120,
    }),
  );
  const id = await run((tx) => billing.draftInvoice(tx, member, ws.clientId, NOW));
  await run((tx) =>
    billing.updateDraft(tx, member, id, { termsDays: 365, discountCents: 0, taxBasisPoints, note: "" }),
  );
  const send = () => run((tx) => billing.sendInvoice(tx, member, id, NOW));
  const credit = (netCents: number | null, reason: CreditInput["reason"] = "Two hours were counted twice") =>
    run((tx) => creditInvoice(tx, member, id, { netCents, reason }, NOW));
  const read = async (which = id) => {
    const found = await run((tx) => invoiceForMember(tx, member, which));
    if (!found) throw new Error("No invoice");
    return found.document;
  };
  const input = { method: "bank" as const, receivedOn: TODAY, note: "" };
  const pay = (amountCents: number) => run((tx) => recordPayment(tx, member, id, { ...input, amountCents }, NOW));
  const giveBack = (amountCents: number) =>
    run((tx) => recordGivenBack(tx, member, id, { ...input, amountCents }, NOW));
  const list = () => run((tx) => billing.listInvoices(tx, member));
  const voided = (which: string) => run((tx) => billing.voidInvoice(tx, member, which, "Wrong", NOW));
  return { ws, member, run, id, send, credit, read, pay, giveBack, list, voided };
}

describe("a credit for part of an invoice", () => {
  test("has its own number, carries its share of the tax and lowers what is owed", async () => {
    const { id, send, credit, read } = await setUp();
    expect(await send()).toBe("INV-0001");
    const creditId = await credit(5000);

    expect(await read(creditId)).toMatchObject({
      kind: "credit",
      number: "INV-0002",
      footer: "",
      status: "credit",
      issueDate: TODAY,
      creditFor: { id, number: "INV-0001" },
      subtotalCents: 5000,
      taxCents: 275,
      totalCents: 5275,
      balanceCents: 0,
      lines: [{ description: "Two hours were counted twice", amountCents: 5000, minutes: null }],
    });
    expect(await read()).toMatchObject({
      status: "sent",
      totalCents: 21100,
      creditedCents: 5275,
      balanceCents: 15825,
      credits: [{ id: creditId, number: "INV-0002", totalCents: 5275 }],
    });
  });

  test("shows in the list with the invoice it is for, and is never late or owed", async () => {
    const { ws, run, send, credit, list } = await setUp();
    await send();
    await credit(5000);
    const [newest, invoice] = await list();
    expect(newest).toMatchObject({ status: "credit", creditFor: "INV-0001", totalCents: 5275, balanceCents: 0 });
    expect(invoice).toMatchObject({ status: "sent", creditFor: null, creditedCents: 5275, balanceCents: 15825 });
    expect(await run((tx) => lateInvoices(tx, ws.id, "2027-06-01"))).toEqual([]);
  });

  test("leaves only the rest to pay", async () => {
    const { send, credit, pay, read } = await setUp();
    await send();
    await credit(5000);
    expect(await refusal(pay(15826))).toBe("Only $158.25 is left to pay on this invoice.");
    await pay(15825);
    expect(await read()).toMatchObject({ status: "paid", balanceCents: 0 });
  });

  test("several of them, down to the last cent, leave nothing owed", async () => {
    const { send, credit, read } = await setUp(333);
    await send();
    for (let i = 0; i < 3; i++) await credit(3333);
    await credit(null);
    expect(await read()).toMatchObject({ status: "paid", creditedCents: 20666, balanceCents: 0 });
    expect(await refusal(credit(null))).toBe("All of INV-0001 has been credited already.");
  });

  test("can't be for more than is left", async () => {
    const { send, credit, list } = await setUp();
    await send();
    await credit(15000);
    expect(await refusal(credit(5001))).toBe("Only $50 before tax is left to credit on this invoice.");
    expect(await list()).toHaveLength(2);
  });
});

describe("a credit for all of it", () => {
  test("comes to what the invoice did, and nobody owes anything", async () => {
    const { ws, run, send, credit, read } = await setUp();
    await send();
    expect((await read(await credit(null))).totalCents).toBe(21100);
    expect(await read()).toMatchObject({ status: "paid", balanceCents: 0, paidCents: 0 });
    // A credit gives money back. Only a void puts the hours back to be billed again.
    expect(await run((tx) => unbilledByClient(tx, ws.id))).toEqual([]);
  });

  test("on a paid invoice shows what to give back, and that can be written down", async () => {
    const { send, pay, credit, giveBack, read } = await setUp();
    await send();
    await pay(21100);
    await credit(10000);
    expect(await read()).toMatchObject({ status: "paid", paidCents: 21100, balanceCents: -10550 });
    expect(await refusal(giveBack(10551))).toBe("Only $105.50 was paid that has to go back.");
    await giveBack(10550);
    expect(await read()).toMatchObject({ status: "paid", paidCents: 10550, balanceCents: 0 });
    expect(await refusal(giveBack(1))).toBe("Nothing was paid here that has to go back.");
  });
});

describe("a credit is refused", () => {
  test("on a draft, on a void invoice and on another credit", async () => {
    const one = await setUp();
    expect(await refusal(one.credit(null))).toBe("This is still a draft, so change it instead.");
    await one.send();
    await one.voided(one.id);
    expect(await refusal(one.credit(null))).toBe("This invoice is void, so there is nothing to take off it.");

    const two = await setUp();
    await two.send();
    const creditId = await two.credit(100);
    const again = two.run((tx) => creditInvoice(tx, two.member, creditId, { netCents: null, reason: "x" }, NOW));
    expect(await refusal(again)).toMatch(/is a credit already/);
  });

  test("for a member, and for someone from another workspace", async () => {
    const { ws, id, member, send } = await setUp();
    await send();
    const userId = await d.join(ws.id, "member");
    const plain = { ...member, userId, role: "member" as const, canManage: false };
    const asMember = d.as(userId, (tx) => creditInvoice(tx, plain, id, { netCents: null, reason: "x" }, NOW));
    expect(await refusal(asMember)).toMatch(/isn't there/);
    const other = await d.workspace();
    const stranger = d.as(other.owner, (tx) =>
      creditInvoice(tx, ownerOf(other), id, { netCents: null, reason: "x" }, NOW),
    );
    expect(await refusal(stranger)).toMatch(/isn't there/);
  });
});

test("an invoice is voided only after its credit, and voiding the credit puts the money back on it", async () => {
  const { id, send, credit, voided, read } = await setUp();
  await send();
  const creditId = await credit(5000);
  expect(await refusal(voided(id))).toBe("This invoice has a credit. Void the credit first.");
  await voided(creditId);
  expect(await read(creditId)).toMatchObject({ status: "void" });
  expect(await read()).toMatchObject({ status: "sent", creditedCents: 0, balanceCents: 21100, credits: [] });
  await voided(id);
  expect(await read()).toMatchObject({ status: "void" });
});

test("an unfinished credit is never taken for a client's open draft", async () => {
  const { ws, member, run, id, send } = await setUp();
  await send();
  const [half] = await run((tx) =>
    tx
      .insert(invoices)
      .values({
        workspaceId: ws.id,
        clientId: ws.clientId,
        kind: "credit",
        creditsInvoiceId: id,
        issueDate: "2026-12-01",
        dueDate: "2027-01-01",
      })
      .returning({ id: invoices.id }),
  );
  await run((tx) =>
    tx
      .insert(invoiceLines)
      .values({ workspaceId: ws.id, invoiceId: half!.id, position: 1, amountCents: 5, description: "" }),
  );
  const made = await run((tx) => billing.draftInvoice(tx, member, ws.clientId, NOW, { emptyIsFine: true }));
  expect(made).not.toBe(half!.id);
  const [kind] = await run((tx) => tx.select({ kind: invoices.kind }).from(invoices).where(eq(invoices.id, made)));
  expect(kind).toEqual({ kind: "invoice" });
});

test("the client sees the credit and the invoice at their link, and no other client does", async () => {
  const { ws, member, id, send, credit } = await setUp();
  await send();
  const creditId = await credit(5000);
  const at = async (clientId: string, workspace: typeof ws, by = member) => {
    const url = await d.as(workspace.owner, (tx) => newClientLink(tx, by, clientId, NOW));
    const hash = hashToken(url.split("/").at(-1)!);
    return d.asLink(hash, async (tx) => {
      const owner = await linkOwner(tx);
      return [await invoiceForClient(tx, owner!, creditId), await invoiceForClient(tx, owner!, id)];
    });
  };
  const [theCredit, theInvoice] = await at(ws.clientId, ws);
  expect(theCredit).toMatchObject({ status: "credit", creditFor: { number: "INV-0001" }, totalCents: 5275 });
  expect(theInvoice).toMatchObject({ balanceCents: 15825, credits: [{ number: "INV-0002" }] });
  const other = await d.workspace();
  expect(await at(other.clientId, other, ownerOf(other))).toEqual([null, null]);
});

test("a credit has a PDF", async () => {
  const { send, credit, read } = await setUp();
  await send();
  const pdf = await invoicePdf(await read(await credit(null)));
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
});

test("tax and sales each come off in full, even when a credit's tax was rounded", async () => {
  const { run, member, id, send, credit, read, voided } = await setUp(1000);
  await run((tx) => billing.saveLine(tx, member, id, { description: "Setup", amountCents: 980_006 }));
  await send();
  const one = await credit(500_003);
  const two = await credit(null);
  const parts = [await read(one), await read(two)];
  const whole = await read();
  expect(whole).toMatchObject({ subtotalCents: 1_000_006, taxCents: 100_001, balanceCents: 0 });
  expect(parts.map((part) => part.subtotalCents)).toEqual([500_003, 500_003]);
  expect(parts.map((part) => part.taxCents)).toEqual([50_000, 50_001]);
  expect(parts[1]!.lines).toHaveLength(1);
  await voided(one);
  expect(await read(await credit(null))).toMatchObject({ subtotalCents: 500_003, taxCents: 50_000 });
});
