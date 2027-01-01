import { eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { atWork, ME, only, toldWhy } from "@test/at-work";
import { monthsOf } from "./client-year";
import { listClients, saveClient, type ClientInput } from "./clients";
import { draftInvoice } from "./drafts";
import { addPayment, cancelInvoice, issueInvoice } from "./invoices";
import { business, clients, projects } from "./schema";

const DETAILS = {
  name: "Marsh Bakery",
  email: "pay@marsh.example",
  address: "1 Mill Lane",
  color: "coral",
  rateCents: 12000,
  paymentTermsDays: 14,
} as const;
const NEW: ClientInput = { id: null, ...DETAILS, firstProject: "" };

async function setUp() {
  const at = await atWork();
  const save = (more: Partial<ClientInput> = {}) => at.run((tx) => saveClient(tx, { ...NEW, ...more }));
  const saved = (id: string) => at.run(async (tx) => only(await tx.select().from(clients).where(eq(clients.id, id))));
  const projectsOf = (id: string) => at.run((tx) => tx.select().from(projects).where(eq(projects.clientId, id)));
  return { ...at, save, saved, projectsOf, list: () => at.run(listClients) };
}

test("a client's year tells paid, sent, not billed and not billable hours apart", async () => {
  const { clientId, run, log } = await atWork();
  const now = new Date("2026-12-09T15:00:00Z");
  await run((tx) => tx.update(business).set({ name: "Pike Software" }));
  const draft = () => run((tx) => draftInvoice(tx, ME, clientId));
  const invoice = async (paidCents: number) => {
    const id = await draft();
    await run((tx) => issueInvoice(tx, ME, id, now));
    const payment = { amountCents: paidCents, receivedOn: "2026-12-09", note: "" };
    if (paidCents) await run((tx) => addPayment(tx, ME, id, payment, now));
    return id;
  };
  const states = async () => {
    const months = await run((tx) => monthsOf(tx, clientId, "2026-12-09"));
    return months.map(({ month, state, minutes }) => [month, state, minutes]).sort();
  };

  await log(1, { workDate: "2026-09-01" });
  await invoice(10_000);
  await log(2, { workDate: "2026-10-01" });
  await invoice(5_000);
  await log(3, { workDate: "2026-11-01" });
  const unpaid = await invoice(0);
  await log(4, { workDate: "2026-12-01" });
  await draft();
  await log(5, { workDate: "2026-12-01", billable: false });

  expect(await states()).toEqual([
    ["2026-09", "paid", 60],
    ["2026-10", "sent", 120],
    ["2026-11", "sent", 180],
    ["2026-12", "free", 300],
    ["2026-12", "open", 240],
  ]);
  await run((tx) => cancelInvoice(tx, unpaid, now));
  expect(await states()).toContainEqual(["2026-11", "open", 180]);
});

describe("the list of clients", () => {
  test("only finished, billable hours are waiting to be billed, and projects never multiply them", async () => {
    const { clientId, run, log, list } = await setUp();
    await log(1);
    await log(1);
    await log(1, { billable: false });
    await log(0, { minutes: null, startedAt: new Date("2026-12-09T09:00:00Z") });
    await run((tx) => tx.insert(projects).values({ clientId, name: "Second" }));
    expect(await list()).toMatchObject([{ unbilledCents: 20000, projectCount: 2, archived: false }]);
  });

  test("an archived client says so", async () => {
    const { run, list } = await setUp();
    await run((tx) => tx.update(clients).set({ archivedAt: new Date() }));
    expect(await list()).toMatchObject([{ archived: true, color: "sun" }]);
  });
});

describe("saving a client", () => {
  test("a new client keeps what was typed and has a General project at once", async () => {
    const { save, saved, projectsOf } = await setUp();
    const id = await save();
    expect(await saved(id)).toMatchObject(DETAILS);
    expect(await projectsOf(id)).toMatchObject([{ name: "General" }]);
    expect(await projectsOf(await save({ name: "Fern", firstProject: "Website" }))).toMatchObject([
      { name: "Website" },
    ]);
  });

  test("changing a client changes it and makes no second project", async () => {
    const { save, saved, projectsOf } = await setUp();
    const id = await save();
    await save({ id, name: "Marsh Bakehouse", rateCents: null });
    expect(await saved(id)).toMatchObject({ name: "Marsh Bakehouse", rateCents: null });
    expect(await projectsOf(id)).toHaveLength(1);
  });

  test("two clients can't have the same name, however it is capitalised", async () => {
    const { save, clientId } = await setUp();
    await save();
    expect(await toldWhy(save({ name: "marsh bakery" }))).toBe("You already have a client called Marsh Bakery.");
    expect(await toldWhy(save({ id: clientId }))).toBe("You already have a client called Marsh Bakery.");
  });

  test("a client's own rounding and need for a note are kept, and left alone when not given", async () => {
    const { save, saved } = await setUp();
    const id = await save({ roundMinutes: 15, noteRequired: true });
    await save({ id });
    expect(await saved(id)).toMatchObject({ roundMinutes: 15, noteRequired: true });
    await save({ id, roundMinutes: null, noteRequired: false });
    expect(await saved(id)).toMatchObject({ roundMinutes: null, noteRequired: false });
  });
});
