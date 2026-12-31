import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { ownerOf, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { files, receiptInboxes } from "@/db/schema";
import { messageFrom } from "./action";
import { deleteExpense, listExpenses, saveExpense } from "./expenses";
import { openFile } from "./files";
import { draftInvoice, sendInvoice } from "./invoices";
import type { Member } from "./member";
import * as receipts from "./receipts";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());
afterEach(() => vi.unstubAllEnvs());

const NOW = new Date("2026-12-09T15:00:00Z");
const pdf = (words = "one", name = "Taxi.pdf") => new File([`%PDF-1.7 ${words}`], name, { type: "text/html" });

async function setUp() {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const expense = () =>
    run((tx) =>
      saveExpense(tx, owner, {
        id: null,
        projectId: ws.projectId,
        day: "2026-03-04",
        description: "Taxi",
        amountCents: 4500,
        billable: true,
      }),
    );
  const put = (id: string, receipt: Parameters<typeof receipts.putReceipt>[3], who: Member = owner) =>
    d.as(who.userId, (tx) => receipts.putReceipt(tx, who, id, receipt));
  const keep = (upload = pdf(), who: Member = owner) => d.as(who.userId, (tx) => receipts.keepReceipt(tx, who, upload));
  const waiting = (who: Member = owner) => d.as(who.userId, (tx) => receipts.waitingReceipts(tx, who));
  const list = () => run((tx) => listExpenses(tx, owner));
  const stored = () => run((tx) => tx.select({ name: files.name, type: files.contentType }).from(files));
  const join = async (role: "manager" | "member"): Promise<Member> => ({
    ...owner,
    userId: await d.join(ws.id, role),
    role,
    canManage: role === "manager",
  });
  return { ws, owner, run, expense, put, keep, waiting, list, stored, join };
}

async function refused(work: Promise<unknown>): Promise<string | null> {
  try {
    await work;
  } catch (error) {
    return messageFrom(error);
  }
  throw new Error("Expected a refusal, and it went through.");
}

describe("a receipt on an expense", () => {
  test("is shown with it, can be opened, and is replaced by the next one", async () => {
    const { owner, run, expense, put, list, stored } = await setUp();
    const id = await expense();
    await put(id, { upload: pdf("one", "First.pdf") });
    const [before] = await list();
    expect(before?.receipt).toEqual({ id: expect.any(String), name: "First.pdf" });

    await put(id, { upload: pdf("two", "Second.pdf") });
    const [after] = await list();
    expect(after?.receipt?.name).toBe("Second.pdf");
    const file = await run((tx) => openFile(tx, owner, after!.receipt!.id));
    expect(new TextDecoder().decode(file!.content)).toBe("%PDF-1.7 two");
    // The type comes from the file, not from what the browser said, and the first one is gone.
    expect(await stored()).toEqual([{ name: "Second.pdf", type: "application/pdf" }]);
  });

  test("can still be added and replaced after the expense was billed, and nothing else changes", async () => {
    const { ws, owner, run, expense, put, list } = await setUp();
    const id = await expense();
    await run(async (tx) => sendInvoice(tx, owner, await draftInvoice(tx, owner, ws.clientId, NOW), NOW));
    await put(id, { upload: pdf() });
    await put(id, { upload: pdf("two", "Second.pdf") });
    expect(await list()).toMatchObject([
      { amountCents: 4500, invoice: { number: "INV-0001" }, receipt: { name: "Second.pdf" } },
    ]);
  });

  test("has to be a photo or a PDF, and not empty or too large", async () => {
    const { expense, put, stored } = await setUp();
    const id = await expense();
    const page = new File(["<script>alert(1)</script>"], "receipt.pdf", { type: "application/pdf" });
    expect(await refused(put(id, { upload: page }))).toBe("A receipt is a photo or a PDF. Choose one of those.");
    expect(await refused(put(id, { upload: new File([], "empty.pdf") }))).toMatch(/is empty/);
    const large = new File(["%PDF-", new Uint8Array(4 * 1024 * 1024)], "large.pdf");
    expect(await refused(put(id, { upload: large }))).toMatch(/over 4 MB/);
    expect(await stored()).toEqual([]);
  });

  test("goes with the expense when that is deleted", async () => {
    const { owner, run, expense, put, stored, waiting } = await setUp();
    const id = await expense();
    await put(id, { upload: pdf() });
    await run((tx) => deleteExpense(tx, owner, id));
    expect(await stored()).toEqual([]);
    expect(await waiting()).toEqual([]);
  });

  test("is for owners and managers of that workspace", async () => {
    const { expense, put, join } = await setUp();
    const id = await expense();
    const member = await join("member");
    expect(await refused(put(id, { upload: pdf() }, member))).toBe("Only owners and managers can record expenses.");
    const other = await d.workspace();
    expect(await refused(put(id, { upload: pdf() }, ownerOf(other)))).toMatch(/isn't there any more/);
    await put(id, { upload: pdf() }, await join("manager"));
  });
});

describe("receipts that wait", () => {
  test("are made into an expense once", async () => {
    const { expense, put, keep, waiting, list } = await setUp();
    const fileId = await keep();
    expect(await waiting()).toMatchObject([{ id: fileId, name: "Taxi.pdf", from: null }]);
    await put(await expense(), { fileId });
    expect(await waiting()).toEqual([]);
    expect(await list()).toMatchObject([{ receipt: { id: fileId } }]);
    expect(await refused(put(await expense(), { fileId }))).toBe(
      "That receipt isn't waiting any more. Reload the page.",
    );
  });

  test("a manager sees everyone's, a member only their own, and another workspace none", async () => {
    const { ws, keep, waiting, join } = await setUp();
    const member = await join("member");
    const mine = await keep(pdf("mine"));
    const theirs = await keep(pdf("theirs"), member);
    expect(new Set((await waiting()).map(({ id }) => id))).toEqual(new Set([mine, theirs]));
    expect((await waiting()).find(({ id }) => id === theirs)?.from).toBeTruthy();
    expect((await waiting(member)).map(({ id }) => id)).toEqual([theirs]);
    const other = await d.workspace();
    expect(await waiting(ownerOf(other))).toEqual([]);
    const reach = d.as(other.owner, (tx) => receipts.deleteWaiting(tx, ownerOf(other), mine));
    expect(await refused(reach)).toMatch(/isn't waiting/);
    await d.as(ws.owner, (tx) => receipts.deleteWaiting(tx, ownerOf(ws), mine));
    expect((await waiting()).map(({ id }) => id)).toEqual([theirs]);
  });

  test("a receipt that is on an expense can't be deleted as one that waits", async () => {
    const { owner, run, expense, put, list } = await setUp();
    const id = await expense();
    await put(id, { upload: pdf() });
    const { receipt } = (await list())[0]!;
    expect(await refused(run((tx) => receipts.deleteWaiting(tx, owner, receipt!.id)))).toMatch(/isn't waiting/);
  });
});

describe("an address for receipts", () => {
  test("is the person's own, and a new one takes its place", async () => {
    vi.stubEnv("RECEIPTS_DOMAIN", "Receipts.Example");
    vi.stubEnv("RESEND_WEBHOOK_SECRET", "whsec_eA==");
    vi.stubEnv("RESEND_API_KEY", "re_x");
    const { ws, owner, run, join } = await setUp();
    const address = () => run((tx) => receipts.receiptAddress(tx, owner));
    expect(await address()).toBeNull();
    await run((tx) => receipts.newReceiptAddress(tx, owner));
    const old = await address();
    expect(old).toMatch(/^[a-z0-9]{20}@receipts\.example$/);
    await run((tx) => receipts.newReceiptAddress(tx, owner));
    expect(await address()).not.toBe(old);
    const all = await d.db.select().from(receiptInboxes).where(eq(receiptInboxes.workspaceId, ws.id));
    expect(all).toHaveLength(1);

    // Not even an owner can read someone else's.
    const member = await join("member");
    await d.as(member.userId, (tx) => receipts.newReceiptAddress(tx, member));
    expect(await run((tx) => tx.select().from(receiptInboxes))).toHaveLength(1);
  });

  test("isn't given when email isn't set up here", async () => {
    vi.stubEnv("RECEIPTS_DOMAIN", "");
    const { owner, run } = await setUp();
    expect(await run((tx) => receipts.receiptAddress(tx, owner))).toBeNull();
    expect(await refused(run((tx) => receipts.newReceiptAddress(tx, owner)))).toMatch(/aren't set up/);
  });
});
