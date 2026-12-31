import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { first, onSupabase, refusal, testDatabase } from "@test/database";
import { CURRENCIES } from "@/domain/money";
import * as t from "./schema";

/** Ways around the rules that a review found. Each one worked once. */

let d: Awaited<ReturnType<typeof testDatabase>>;
type Workspace = Awaited<ReturnType<typeof d.workspace>>;

beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const hours = (ws: Workspace, userId = ws.owner) => ({
  workspaceId: ws.id,
  userId,
  projectId: ws.projectId,
  workDate: "2026-12-09",
  minutes: 60,
});

const logged = (ws: Workspace, by = ws.owner) =>
  d.as(by, async (tx) => first(await tx.insert(t.timeEntries).values(hours(ws, by)).returning()));

const invoiceOf = (ws: Workspace) =>
  d.as(ws.owner, async (tx) =>
    first(
      await tx
        .insert(t.invoices)
        .values({ workspaceId: ws.id, clientId: ws.clientId, issueDate: "2026-12-01", dueDate: "2026-12-31" })
        .returning(),
    ),
  );

describe("moving things between workspaces", () => {
  test("an owner can't pull someone into another workspace, or turn one person into another", async () => {
    const [mine, theirs] = [await d.workspace(), await d.workspace()];
    const helper = await d.join(mine.id, "member");
    const change = (to: Partial<typeof t.memberships.$inferInsert>) =>
      refusal(d.as(mine.owner, (tx) => tx.update(t.memberships).set(to).where(eq(t.memberships.userId, helper))));
    expect(await change({ workspaceId: theirs.id })).toMatch(/permission denied/);
    expect(await change({ userId: theirs.owner })).toMatch(/permission denied/);
    await d.as(mine.owner, (tx) =>
      tx.update(t.memberships).set({ role: "manager" }).where(eq(t.memberships.userId, helper)),
    );
  });

  test("time can't visit a workspace of your own to be approved there", async () => {
    const [theirs, own] = [await d.workspace(), await d.workspace()];
    const helper = await d.join(theirs.id, "member");
    await d.db.insert(t.memberships).values({ workspaceId: own.id, userId: helper, role: "owner" });
    const entry = await logged(theirs, helper);
    const move = d.as(helper, (tx) =>
      tx
        .update(t.timeEntries)
        .set({ workspaceId: own.id, projectId: own.projectId })
        .where(eq(t.timeEntries.id, entry.id)),
    );
    expect(await refusal(move)).toMatch(/moved to another workspace/);
  });

  test("an invoice can't take another workspace's hours or expenses", async () => {
    const [mine, theirs] = [await d.workspace(), await d.workspace()];
    const entry = await logged(theirs);
    const invoice = await invoiceOf(mine);
    const take = d.as(mine.owner, (tx) =>
      tx.insert(t.billedTime).values({ workspaceId: mine.id, invoiceId: invoice.id, timeEntryId: entry.id }),
    );
    expect(await refusal(take)).toMatch(/foreign key/);
  });

  test("a manager can't log time for someone who doesn't work there", async () => {
    const ws = await d.workspace();
    const stranger = await d.person();
    const add = d.as(ws.owner, (tx) => tx.insert(t.timeEntries).values(hours(ws, stranger)));
    expect(await refusal(add)).toMatch(/row-level security/);
  });
});

test("an hour on a draft can't be let go by hand and billed again", async () => {
  const ws = await d.workspace();
  const entry = await logged(ws);
  const invoice = await invoiceOf(ws);
  const release = d.as(ws.owner, async (tx) => {
    await tx.insert(t.billedTime).values({ workspaceId: ws.id, invoiceId: invoice.id, timeEntryId: entry.id });
    await tx.update(t.billedTime).set({ releasedAt: new Date() }).where(eq(t.billedTime.timeEntryId, entry.id));
  });
  expect(await refusal(release)).toMatch(/until it is void/);
});

test("an hour can't be taken off its invoice, or put on already let go, to be billed twice", async () => {
  const ws = await d.workspace();
  const entry = await logged(ws);
  const invoice = await invoiceOf(ws);
  const link = { workspaceId: ws.id, invoiceId: invoice.id, timeEntryId: entry.id };
  const put = (more: object) => d.as(ws.owner, (tx) => tx.insert(t.billedTime).values({ ...link, ...more }));
  expect(await refusal(put({ releasedAt: new Date() }))).toMatch(/Take the line off/);
  await put({});
  const remove = d.as(ws.owner, (tx) => tx.delete(t.billedTime).where(eq(t.billedTime.timeEntryId, entry.id)));
  expect(await refusal(remove)).toMatch(/Take the line off/);
  const line = { workspaceId: ws.id, invoiceId: invoice.id, position: 1, description: "Extra", amountCents: 1 };
  const move = d.as(ws.owner, async (tx) => {
    const { id } = first(await tx.insert(t.invoiceLines).values(line).returning());
    await tx.update(t.billedTime).set({ lineId: id }).where(eq(t.billedTime.timeEntryId, entry.id));
  });
  expect(await refusal(move)).toMatch(/moved to another line/);
  await d.as(ws.owner, (tx) => tx.delete(t.invoices).where(eq(t.invoices.id, invoice.id)));
  expect(await d.db.select().from(t.billedTime).where(eq(t.billedTime.timeEntryId, entry.id))).toEqual([]);
});

test("Supabase's public roles can read and run nothing, old or new", async () => {
  await d.db.execute(sql`create or replace function public.made_later() returns int language sql as 'select 1'`);
  const open = await d.query(sql`
    select c.relname as name, r.rolname as role from pg_class c, pg_roles r
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and r.rolname in ('anon', 'authenticated')
      and has_table_privilege(r.oid, c.oid, 'select, insert, update, delete')
    union all
    select p.proname, r.rolname from pg_proc p, pg_roles r
    where p.pronamespace = 'public'::regnamespace and r.rolname in ('anon', 'authenticated')
      and has_function_privilege(r.oid, p.oid, 'execute')`);
  await d.db.execute(sql`drop function public.made_later()`);
  expect(open).toEqual([]);
});

test("one person can make five workspaces and no more, even by handing them on", async () => {
  const someone = await d.person();
  const make = () => d.as(someone, (tx) => tx.execute(sql`select public.create_workspace('X', 'UTC')`));
  for (let i = 0; i < 5; i++) await make();
  const friend = await d.person();
  const theirs = await d.db.select().from(t.memberships).where(eq(t.memberships.userId, someone));
  await d.db
    .insert(t.memberships)
    .values(theirs.map(({ workspaceId }) => ({ workspaceId, userId: friend, role: "owner" as const })));
  await d.db.update(t.memberships).set({ role: "manager" }).where(eq(t.memberships.userId, someone));
  expect(await refusal(make())).toMatch(/already made 5/);
});

test("a workspace needs a time zone that exists", async () => {
  const someone = await d.person();
  const make = (zone: string) => d.as(someone, (tx) => tx.execute(sql`select public.create_workspace('X', ${zone})`));
  expect(await refusal(make("Not/AZone"))).toMatch(/time zone/);
  expect(await refusal(make("Factory"))).toMatch(/time zone/);
  await make("Asia/Kolkata");
  await make("America/Argentina/Buenos_Aires");
});

test("the database takes the currencies the app offers, and only those", async () => {
  const ws = await d.workspace();
  const refused: string[] = [];
  for (const currency of Intl.supportedValuesOf("currency")) {
    await d.db
      .transaction(async (tx) => {
        await tx.update(t.workspaces).set({ currency }).where(eq(t.workspaces.id, ws.id));
      })
      .catch(() => refused.push(currency));
  }
  expect(refused).toContain("JPY");
  expect(CURRENCIES).toEqual(Intl.supportedValuesOf("currency").filter((code) => !refused.includes(code)));
});

// The in-memory database has one connection, so only Supabase itself can show this.
test.skipIf(!onSupabase)("a line can't slip onto an invoice while it is being sent", async () => {
  const ws = await d.workspace();
  const invoice = await invoiceOf(ws);
  let sentLock = () => {};
  const locked = new Promise<void>((resolve) => (sentLock = resolve));
  const sending = d.as(ws.owner, async (tx) => {
    await tx.update(t.invoices).set({ number: "INV-1", sentAt: new Date() }).where(eq(t.invoices.id, invoice.id));
    sentLock();
    await tx.execute(sql`select pg_sleep(0.5)`);
  });
  await locked;
  const line = { workspaceId: ws.id, invoiceId: invoice.id, position: 1, description: "Late", amountCents: 100 };
  const adding = refusal(d.as(ws.owner, (tx) => tx.insert(t.invoiceLines).values(line)));
  await sending;
  expect(await adding).toMatch(/can't be changed/);
});
