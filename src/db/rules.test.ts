import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { first, refusal, testDatabase } from "@test/database";
import { hourlyAmount } from "@/domain/money";
import { rowsOf, type Db } from "./client";
import * as t from "./schema";

/** Each of these was broken in the app this one replaces, or is money or privacy that must not break. */

let d: Awaited<ReturnType<typeof testDatabase>>;
type Workspace = Awaited<ReturnType<typeof d.workspace>>;

beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const hours = (ws: Workspace, minutes: number, userId = ws.owner) => ({
  workspaceId: ws.id,
  userId,
  projectId: ws.projectId,
  workDate: "2026-12-09",
  minutes,
});

async function draft(tx: Db, ws: Workspace, amounts: number[] = [20000]) {
  const invoice = first(
    await tx
      .insert(t.invoices)
      .values({ workspaceId: ws.id, clientId: ws.clientId, issueDate: "2026-12-01", dueDate: "2026-12-31" })
      .returning(),
  );
  await tx.insert(t.invoiceLines).values(
    amounts.map((amountCents, i) => ({
      workspaceId: ws.id,
      invoiceId: invoice.id,
      position: i,
      description: "Work",
      amountCents,
    })),
  );
  return invoice.id;
}

async function send(tx: Db, ws: Workspace, id: string) {
  const rows = rowsOf<{ number: string }>(await tx.execute(sql`select public.take_invoice_number(${ws.id}) as number`));
  await tx
    .update(t.invoices)
    .set({ number: first(rows).number, sentAt: new Date() })
    .where(eq(t.invoices.id, id));
}

const totals = async (tx: Db, id: string) =>
  first(await tx.select().from(t.invoiceTotals).where(eq(t.invoiceTotals.invoiceId, id)));

describe("one workspace never sees another", () => {
  test("not a single row, in any table", async () => {
    const mine = await d.workspace("Mine");
    const theirs = await d.workspace("Theirs");
    await d.as(theirs.owner, async (tx) => {
      await tx.insert(t.timeEntries).values(hours(theirs, 60));
      await send(tx, theirs, await draft(tx, theirs));
    });
    const rows = await d.query<{ name: string }>(
      sql`select table_name as name from information_schema.columns where table_schema = 'public' and column_name = 'workspace_id'`,
    );
    expect(rows.length).toBeGreaterThan(20);
    await d.as(mine.owner, async (tx) => {
      for (const { name } of rows) {
        const seen = await tx.execute(sql`select 1 from ${sql.identifier(name)} where workspace_id = ${theirs.id}`);
        expect(rowsOf(seen), name).toEqual([]);
      }
    });
  });

  test("nothing can be written into another workspace", async () => {
    const mine = await d.workspace();
    const theirs = await d.workspace();
    expect(
      await refusal(
        d.as(mine.owner, (tx) => tx.insert(t.clients).values({ workspaceId: theirs.id, name: "Mine now" })),
      ),
    ).toMatch(/row-level security/);
    const moved = d.as(mine.owner, (tx) =>
      tx.insert(t.timeEntries).values({ ...hours(mine, 60), projectId: theirs.projectId }),
    );
    expect(await refusal(moved)).toMatch(/foreign key/);
  });

  test("nobody can make themselves a member or an owner", async () => {
    const ws = await d.workspace();
    const stranger = await d.person();
    const join = d.as(stranger, (tx) =>
      tx.insert(t.memberships).values({ workspaceId: ws.id, userId: stranger, role: "owner" }),
    );
    expect(await refusal(join)).toMatch(/permission denied/);
    const member = await d.join(ws.id, "member");
    await d.as(member, (tx) => tx.update(t.memberships).set({ role: "owner" }).where(eq(t.memberships.userId, member)));
    const [row] = await d.db.select().from(t.memberships).where(eq(t.memberships.userId, member));
    expect(row?.role).toBe("member");
  });

  test("every table has row level security on", async () => {
    const rows = await d.query(sql`select tablename from pg_tables where schemaname = 'public' and not rowsecurity`);
    expect(rows).toEqual([]);
  });
});

describe("roles", () => {
  test("a member sees their own hours, and no money", async () => {
    const ws = await d.workspace();
    const member = await d.join(ws.id, "member");
    await d.as(ws.owner, async (tx) => {
      await tx.insert(t.timeEntries).values(hours(ws, 60));
      await draft(tx, ws);
    });
    await d.as(member, async (tx) => {
      await tx.insert(t.timeEntries).values(hours(ws, 30, member));
      expect(await tx.select({ m: t.timeEntries.minutes }).from(t.timeEntries)).toEqual([{ m: 30 }]);
      expect(await tx.select().from(t.invoices)).toEqual([]);
      expect(await tx.select().from(t.invoiceTotals)).toEqual([]);
    });
    await d.as(ws.owner, async (tx) => expect(await tx.select().from(t.timeEntries)).toHaveLength(2));
  });

  test("a member can't approve their own time, or pick their own rate", async () => {
    const ws = await d.workspace();
    const member = await d.join(ws.id, "member");
    const entry = await d.as(member, async (tx) =>
      first(
        await tx
          .insert(t.timeEntries)
          .values({ ...hours(ws, 60, member), rateCents: 99999 })
          .returning(),
      ),
    );
    expect(entry.rateCents).toBe(10000);
    const approve = d.as(member, (tx) => tx.update(t.timeEntries).set({ approvedAt: new Date() }));
    expect(await refusal(approve)).toMatch(/Only an owner or a manager/);
    await d.as(ws.owner, (tx) => tx.update(t.timeEntries).set({ approvedAt: new Date(), approvedBy: ws.owner }));
    expect(await refusal(d.as(member, (tx) => tx.delete(t.timeEntries)))).toMatch(/Approved time can't be changed/);
    await d.as(ws.owner, (tx) => tx.update(t.timeEntries).set({ approvedAt: null, approvedBy: null }));
    await d.as(member, (tx) => tx.update(t.timeEntries).set({ rateCents: 99999 }));
    await d.as(member, async (tx) => expect(first(await tx.select().from(t.timeEntries)).rateCents).toBe(10000));
  });

  test("a workspace keeps an owner", async () => {
    const ws = await d.workspace();
    expect(
      await refusal(d.as(ws.owner, (tx) => tx.delete(t.memberships).where(eq(t.memberships.userId, ws.owner)))),
    ).toMatch(/at least one owner/);
  });
});

describe("rates", () => {
  test("the most exact rate wins, and a later change leaves logged time alone", async () => {
    const ws = await d.workspace();
    await d.as(ws.owner, async (tx) => {
      const rate = async () => first(await tx.insert(t.timeEntries).values(hours(ws, 60)).returning()).rateCents;
      expect(await rate()).toBe(10000);
      await tx.update(t.projects).set({ rateCents: 12000 });
      expect(await rate()).toBe(12000);
      await tx
        .insert(t.projectRates)
        .values({ projectId: ws.projectId, workspaceId: ws.id, userId: ws.owner, rateCents: 15000 });
      expect(await rate()).toBe(15000);
      const all = await tx.select({ r: t.timeEntries.rateCents }).from(t.timeEntries).orderBy(t.timeEntries.rateCents);
      expect(all.map((e) => e.r)).toEqual([10000, 12000, 15000]);
    });
  });
});

describe("invoices", () => {
  test("several hours and several payments don't multiply each other", async () => {
    const ws = await d.workspace();
    await d.as(ws.owner, async (tx) => {
      const id = await draft(tx, ws, [10000, 5000, 5000]);
      await send(tx, ws, id);
      const pay = { workspaceId: ws.id, invoiceId: id, method: "bank" as const, receivedOn: "2026-12-05" };
      await tx.insert(t.payments).values([
        { ...pay, amountCents: 5000 },
        { ...pay, amountCents: 2500 },
      ]);
      expect(await totals(tx, id)).toMatchObject({ totalCents: 20000, paidCents: 7500, balanceCents: 12500 });
    });
  });

  test("tax and discount come from the server's own sum", async () => {
    const ws = await d.workspace();
    await d.as(ws.owner, async (tx) => {
      const id = await draft(tx, ws, [9999]);
      await tx.update(t.invoices).set({ discountCents: 1000, taxBasisPoints: 825 }).where(eq(t.invoices.id, id));
      expect(await totals(tx, id)).toMatchObject({
        subtotalCents: 9999,
        taxCents: 742,
        totalCents: 9741,
        status: "draft",
      });
    });
  });

  test("an hourly line must charge what its hours come to", async () => {
    const ws = await d.workspace();
    await d.as(ws.owner, async (tx) => {
      const invoiceId = await draft(tx, ws);
      const line = { workspaceId: ws.id, invoiceId, position: 9, description: "Work", minutes: 41, rateCents: 9500 };
      await tx.insert(t.invoiceLines).values({ ...line, amountCents: hourlyAmount(41, 9500) });
    });
    const wrong = d.as(ws.owner, async (tx) => {
      const invoiceId = await draft(tx, ws);
      await tx.insert(t.invoiceLines).values({
        workspaceId: ws.id,
        invoiceId,
        position: 9,
        description: "Work",
        minutes: 41,
        rateCents: 9500,
        amountCents: 9500,
      });
    });
    expect(await refusal(wrong)).toMatch(/hourly_amount/);
  });

  test("a sent invoice and its lines are locked, and it can't be deleted", async () => {
    const ws = await d.workspace();
    const id = await d.as(ws.owner, async (tx) => {
      const made = await draft(tx, ws);
      await send(tx, ws, made);
      return made;
    });
    const change = (work: (tx: Db) => Promise<unknown>) => refusal(d.as(ws.owner, work));
    expect(
      await change((tx) => tx.update(t.invoices).set({ dueDate: "2027-06-01" }).where(eq(t.invoices.id, id))),
    ).toMatch(/can't be changed/);
    expect(await change((tx) => tx.update(t.invoices).set({ sentAt: null }).where(eq(t.invoices.id, id)))).toMatch(
      /can't be changed/,
    );
    expect(
      await change((tx) => tx.update(t.invoiceLines).set({ amountCents: 1 }).where(eq(t.invoiceLines.invoiceId, id))),
    ).toMatch(/can't be changed/);
    expect(await change((tx) => tx.delete(t.invoices).where(eq(t.invoices.id, id)))).toMatch(/can't be deleted/);
  });

  test("an hour is billed once, and comes free again when the invoice is voided", async () => {
    const ws = await d.workspace();
    const { entry, sent } = await d.as(ws.owner, async (tx) => {
      const made = first(await tx.insert(t.timeEntries).values(hours(ws, 60)).returning());
      const invoiceId = await draft(tx, ws);
      await tx.insert(t.billedTime).values({ workspaceId: ws.id, invoiceId, timeEntryId: made.id });
      await send(tx, ws, invoiceId);
      return { entry: made.id, sent: invoiceId };
    });
    const again = (tx: Db) =>
      draft(tx, ws).then((invoiceId) =>
        tx.insert(t.billedTime).values({ workspaceId: ws.id, invoiceId, timeEntryId: entry }),
      );
    expect(await refusal(d.as(ws.owner, again))).toMatch(/an_hour_is_billed_once/);
    expect(await refusal(d.as(ws.owner, (tx) => tx.update(t.timeEntries).set({ minutes: 90 })))).toMatch(
      /on an invoice/,
    );
    await d.as(ws.owner, (tx) =>
      tx.update(t.invoices).set({ voidedAt: new Date(), voidReason: "Wrong client" }).where(eq(t.invoices.id, sent)),
    );
    await d.as(ws.owner, again);
  });

  test("numbers follow each other without a gap or a repeat", async () => {
    const ws = await d.workspace();
    const numbers = await d.as(ws.owner, async (tx) => {
      const ids = [await draft(tx, ws), await draft(tx, ws), await draft(tx, ws)];
      for (const id of ids) await send(tx, ws, id);
      return (await tx.select({ n: t.invoices.number }).from(t.invoices).orderBy(t.invoices.number)).map((r) => r.n);
    });
    expect(numbers).toEqual(["INV-0001", "INV-0002", "INV-0003"]);
    const member = await d.join(ws.id, "member");
    expect(await refusal(d.as(member, (tx) => tx.execute(sql`select public.take_invoice_number(${ws.id})`)))).toMatch(
      /Only an owner/,
    );
  });

  test("the same Stripe event can't be saved as two payments", async () => {
    const ws = await d.workspace();
    const pay = d.as(ws.owner, async (tx) => {
      const invoiceId = await draft(tx, ws);
      const row = {
        workspaceId: ws.id,
        invoiceId,
        amountCents: 100,
        method: "card" as const,
        receivedOn: "2026-12-09",
        externalId: "evt_1",
      };
      await tx.insert(t.payments).values(row);
      await tx.insert(t.payments).values(row);
    });
    expect(await refusal(pay)).toMatch(/payments_external_id_key/);
  });
});

describe("a client's link", () => {
  test("opens that client's sent invoices and nothing else", async () => {
    const ws = await d.workspace();
    const theirs = await d.as(ws.owner, async (tx) => {
      const other = first(
        await tx.insert(t.clients).values({ workspaceId: ws.id, name: "Another client" }).returning(),
      );
      await send(tx, ws, await draft(tx, { ...ws, clientId: other.id }));
      await draft(tx, ws);
      const sent = await draft(tx, ws);
      await send(tx, ws, sent);
      const link = { workspaceId: ws.id, clientId: ws.clientId };
      await tx.insert(t.clientLinks).values([
        { ...link, tokenHash: "live", expiresAt: new Date(Date.now() + 1e9) },
        { ...link, tokenHash: "expired", expiresAt: new Date(Date.now() - 1) },
        { ...link, tokenHash: "off", expiresAt: new Date(Date.now() + 1e9), revokedAt: new Date() },
      ]);
      return sent;
    });
    const seen = (hash: string) => d.asLink(hash, (tx) => tx.select({ id: t.invoices.id }).from(t.invoices));
    expect(await seen("live")).toEqual([{ id: theirs }]);
    for (const hash of ["expired", "off", "made up", ""]) expect(await seen(hash), hash).toEqual([]);
    for (const table of [t.clients, t.projects, t.timeEntries, t.expenses, t.workspaces, t.profiles, t.auditLog]) {
      expect(await refusal(d.asLink("live", (tx) => tx.select().from(table)))).toMatch(/permission denied/);
    }
  });
});

describe("history", () => {
  test("every change to money is written down, and nobody can edit it", async () => {
    const ws = await d.workspace();
    await d.as(ws.owner, async (tx) => {
      await send(tx, ws, await draft(tx, ws));
      const rows = await tx.select().from(t.auditLog).where(eq(t.auditLog.tableName, "invoices"));
      expect(rows.map((r) => r.action)).toEqual(["insert", "update"]);
      expect(rows.every((r) => r.actorId === ws.owner)).toBe(true);
    });
    expect(await refusal(d.as(ws.owner, (tx) => tx.delete(t.auditLog)))).toMatch(/permission denied/);
    expect(await refusal(d.db.delete(t.auditLog))).toMatch(/only be added to/);
  });
});
