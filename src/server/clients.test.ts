import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { first, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { billedTime, clients, invoiceLines, invoices, payments, projects, timeEntries } from "@/db/schema";
import { messageFrom } from "./action";
import { listClients, saveClient, type ClientInput } from "./clients";
import type { Member } from "./member";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const NEW: ClientInput = {
  id: null,
  name: "Marsh Bakery",
  email: "pay@marsh.example",
  address: "1 Mill Lane",
  color: "coral",
  rateCents: 12000,
  paymentTermsDays: 14,
  firstProject: "",
};

async function setUp() {
  const ws = await d.workspace();
  const member: Member = {
    userId: ws.owner,
    name: "Person",
    email: "",
    role: "owner",
    canManage: true,
    workspaceId: ws.id,
    workspaceName: "",
    currency: "USD",
    timezone: "UTC",
  };
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const list = () => run((tx) => listClients(tx, member));
  return { ws, member, run, list };
}

type Workspace = Awaited<ReturnType<typeof setUp>>["ws"];

const hour = (tx: Db, ws: Workspace, values: Partial<typeof timeEntries.$inferInsert> = {}) =>
  tx
    .insert(timeEntries)
    .values({
      workspaceId: ws.id,
      userId: ws.owner,
      projectId: ws.projectId,
      workDate: "2026-12-09",
      minutes: 60,
      ...values,
    })
    .returning()
    .then(first);

async function invoice(
  tx: Db,
  ws: Workspace,
  cents: number,
  { number, sent = true, dueDate = "2099-01-01" }: { number: string; sent?: boolean; dueDate?: string },
) {
  const { id } = first(
    await tx
      .insert(invoices)
      .values({ workspaceId: ws.id, clientId: ws.clientId, issueDate: "2026-01-01", dueDate })
      .returning(),
  );
  await tx
    .insert(invoiceLines)
    .values({ workspaceId: ws.id, invoiceId: id, position: 1, description: "Work", amountCents: cents });
  if (sent) await tx.update(invoices).set({ number, sentAt: new Date() }).where(eq(invoices.id, id));
  return id;
}

async function refused(work: Promise<unknown>): Promise<string | null> {
  try {
    await work;
  } catch (error) {
    return messageFrom(error);
  }
  throw new Error("Expected a refusal, and it saved.");
}

describe("the list of clients", () => {
  test("two hours and two invoices never multiply each other", async () => {
    const { ws, run, list } = await setUp();
    await run(async (tx) => {
      await hour(tx, ws);
      await hour(tx, ws);
      await tx.insert(projects).values({ workspaceId: ws.id, clientId: ws.clientId, name: "Second" });
      await invoice(tx, ws, 5000, { number: "1" });
      const second = await invoice(tx, ws, 7000, { number: "2" });
      for (const amountCents of [1000, 500]) {
        await tx
          .insert(payments)
          .values({ workspaceId: ws.id, invoiceId: second, amountCents, method: "bank", receivedOn: "2026-02-01" });
      }
    });
    expect(await list()).toMatchObject([
      { unbilledCents: 20000, balanceCents: 10500, projectCount: 2, overdue: false, archived: false },
    ]);
  });

  test("only finished, billable hours on no invoice are unbilled", async () => {
    const { ws, run, list } = await setUp();
    await run(async (tx) => {
      await hour(tx, ws);
      await hour(tx, ws, { billable: false });
      await hour(tx, ws, { minutes: null, startedAt: new Date("2026-12-09T09:00:00Z") });
      const billed = await hour(tx, ws);
      const invoiceId = await invoice(tx, ws, 10000, { number: "1", sent: false });
      await tx.insert(billedTime).values({ workspaceId: ws.id, invoiceId, timeEntryId: billed.id });
    });
    expect(await list()).toMatchObject([{ unbilledCents: 10000 }]);
  });

  test("a draft or a void invoice is not owed", async () => {
    const { ws, run, list } = await setUp();
    await run(async (tx) => {
      await invoice(tx, ws, 5000, { number: "1", sent: false, dueDate: "2026-01-02" });
      const voided = await invoice(tx, ws, 7000, { number: "2", dueDate: "2026-01-02" });
      await tx.update(invoices).set({ voidedAt: new Date() }).where(eq(invoices.id, voided));
    });
    expect(await list()).toMatchObject([{ balanceCents: 0, overdue: false }]);
  });

  test("an invoice paid too much settles no other", async () => {
    const { ws, run, list } = await setUp();
    await run(async (tx) => {
      await invoice(tx, ws, 5000, { number: "1" });
      const invoiceId = await invoice(tx, ws, 7000, { number: "2" });
      await tx
        .insert(payments)
        .values({ workspaceId: ws.id, invoiceId, amountCents: 9000, receivedOn: "2026-01-03", method: "bank" });
    });
    expect(await list()).toMatchObject([{ balanceCents: 5000 }]);
  });

  test("a client with money past its date is overdue", async () => {
    const { ws, run, list } = await setUp();
    await run(async (tx) => {
      await invoice(tx, ws, 5000, { number: "1" });
      await invoice(tx, ws, 7000, { number: "2", dueDate: "2026-01-02" });
    });
    expect(await list()).toMatchObject([{ balanceCents: 12000, overdue: true }]);
  });

  test("an archived client says so, and another workspace's clients stay out", async () => {
    const { ws, run, list } = await setUp();
    await setUp();
    await run((tx) => tx.update(clients).set({ archivedAt: new Date() }).where(eq(clients.id, ws.clientId)));
    expect(await list()).toMatchObject([{ id: ws.clientId, archived: true, color: "sun" }]);
    expect(await list()).toHaveLength(1);
  });
});

describe("saving a client", () => {
  test("a new client keeps what was typed and has a General project at once", async () => {
    const { member, run } = await setUp();
    const id = await run((tx) => saveClient(tx, member, NEW));
    const [saved] = await run((tx) => tx.select().from(clients).where(eq(clients.id, id)));
    expect(saved).toMatchObject({
      name: "Marsh Bakery",
      email: "pay@marsh.example",
      address: "1 Mill Lane",
      color: "coral",
      rateCents: 12000,
      paymentTermsDays: 14,
    });
    const made = await run((tx) => tx.select().from(projects).where(eq(projects.clientId, id)));
    expect(made).toMatchObject([{ name: "General" }]);
  });

  test("the first project takes the name the person gave", async () => {
    const { member, run } = await setUp();
    const id = await run((tx) => saveClient(tx, member, { ...NEW, firstProject: "Website" }));
    const made = await run((tx) => tx.select().from(projects).where(eq(projects.clientId, id)));
    expect(made).toMatchObject([{ name: "Website" }]);
  });

  test("changing a client changes it and makes no second project", async () => {
    const { member, run, list } = await setUp();
    const id = await run((tx) => saveClient(tx, member, NEW));
    await run((tx) => saveClient(tx, member, { ...NEW, id, name: "Marsh Bakehouse", rateCents: null }));
    const [saved] = await run((tx) => tx.select().from(clients).where(eq(clients.id, id)));
    expect(saved).toMatchObject({ name: "Marsh Bakehouse", rateCents: null });
    expect((await list()).find((c) => c.id === id)).toMatchObject({ projectCount: 1 });
  });

  test("two clients can't have the same name, however it is capitalised", async () => {
    const { member, run } = await setUp();
    await run((tx) => saveClient(tx, member, NEW));
    const again = run((tx) => saveClient(tx, member, { ...NEW, name: "marsh bakery" }));
    expect(await refused(again)).toBe("You already have a client called Marsh Bakery.");
    const other = await run((tx) => saveClient(tx, member, { ...NEW, name: "Harbor" }));
    const renamed = run((tx) => saveClient(tx, member, { ...NEW, id: other }));
    expect(await refused(renamed)).toBe("You already have a client called Marsh Bakery.");
  });

  test("a member can't add or change a client, whatever the app believes about them", async () => {
    const { ws, member, list } = await setUp();
    const userId = await d.join(ws.id, "member");
    const honest: Member = { ...member, userId, role: "member", canManage: false };
    const forged: Member = { ...member, userId };
    const before = await list();
    for (const who of [honest, forged]) {
      for (const id of [null, ws.clientId]) {
        const save = d.as(userId, (tx) => saveClient(tx, who, { ...NEW, id }));
        expect(await refused(save)).toBeTruthy();
      }
    }
    expect(await list()).toEqual(before);
  });
});
