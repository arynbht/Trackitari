import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { and, eq } from "drizzle-orm";
import { first, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { billedTime, clients, invoiceLines, invoices, memberships, profiles, projects, timeEntries } from "@/db/schema";
import type { Member } from "./member";
import { earnedByDay, report, reportAsked, toCsv, type Grouping, type ReportRow } from "./reports";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const DECEMBER = { from: "2026-12-01", to: "2026-12-31" };

async function setUp() {
  const ws = await d.workspace();
  const owner: Member = {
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
  const hour = (values: Partial<typeof timeEntries.$inferInsert> = {}, userId = ws.owner) =>
    d.as(userId, (tx) =>
      tx
        .insert(timeEntries)
        .values({
          workspaceId: ws.id,
          userId,
          projectId: ws.projectId,
          workDate: "2026-12-09",
          minutes: 60,
          ...values,
        })
        .returning()
        .then(first),
    );
  /** A second client at $200 an hour, with one project. */
  const harbor = () =>
    run(async (tx) => {
      const client = first(
        await tx
          .insert(clients)
          .values({ workspaceId: ws.id, name: "Harbor", color: "coral", rateCents: 20000 })
          .returning(),
      );
      return first(
        await tx.insert(projects).values({ workspaceId: ws.id, clientId: client.id, name: "Booking" }).returning(),
      );
    });
  const grouped = (by: Grouping, as = owner) => d.as(as.userId, (tx) => report(tx, as, { ...DECEMBER, by }));
  return { ws, owner, run, hour, harbor, grouped };
}

async function invoice(
  tx: Db,
  ws: { id: string; clientId: string },
  entryId: string,
  { number, sent }: { number: string; sent: boolean },
) {
  const { id } = first(
    await tx
      .insert(invoices)
      .values({ workspaceId: ws.id, clientId: ws.clientId, issueDate: "2026-12-10", dueDate: "2099-01-01" })
      .returning(),
  );
  await tx
    .insert(invoiceLines)
    .values({ workspaceId: ws.id, invoiceId: id, position: 1, description: "Work", amountCents: 10000 });
  await tx.insert(billedTime).values({ workspaceId: ws.id, invoiceId: id, timeEntryId: entryId });
  if (sent) await tx.update(invoices).set({ number, sentAt: new Date() }).where(eq(invoices.id, id));
  return id;
}

describe("a report", () => {
  test("by client: hours, billable hours, what they earned and what an hour earned, most money first", async () => {
    const { ws, hour, harbor, grouped } = await setUp();
    const booking = await harbor();
    await hour();
    await hour({ minutes: 30, billable: false });
    await hour({ projectId: booking.id, minutes: 90 });

    expect(await grouped("client")).toEqual([
      {
        id: booking.clientId,
        name: "Harbor",
        detail: "",
        color: "coral",
        minutes: 90,
        billableMinutes: 90,
        earnedCents: 30000,
        invoicedCents: 0,
        hourCents: 20000,
      },
      {
        id: ws.clientId,
        name: "Test workspace client",
        detail: "",
        color: "sun",
        minutes: 90,
        billableMinutes: 60,
        earnedCents: 10000,
        invoicedCents: 0,
        hourCents: 6667,
      },
    ]);
  });

  test("by project, a project says whose it is and takes that client's colour", async () => {
    const { hour, harbor, grouped } = await setUp();
    const booking = await harbor();
    await hour();
    await hour({ projectId: booking.id });

    expect(await grouped("project")).toMatchObject([
      { id: booking.id, name: "Booking", detail: "Harbor", color: "coral", earnedCents: 20000 },
      { name: "Project", detail: "Test workspace client", color: "sun", earnedCents: 10000 },
    ]);
  });

  test("only finished time inside the period counts, both its first and last day included", async () => {
    const { hour, grouped } = await setUp();
    await hour({ workDate: "2026-12-01" });
    await hour({ workDate: "2026-12-31" });
    await hour({ workDate: "2026-11-30" });
    await hour({ workDate: "2027-01-01" });
    await hour({ minutes: null, startedAt: new Date("2026-12-09T09:00:00Z") });

    expect(await grouped("client")).toMatchObject([{ minutes: 120, earnedCents: 20000 }]);
  });

  test("invoiced is only what is on a sent invoice that still stands", async () => {
    const { ws, run, hour, grouped } = await setUp();
    const sent = await hour();
    const drafted = await hour();
    const voided = await hour();
    await hour();
    await run(async (tx) => {
      await invoice(tx, ws, sent.id, { number: "1", sent: true });
      await invoice(tx, ws, drafted.id, { number: "2", sent: false });
      const gone = await invoice(tx, ws, voided.id, { number: "3", sent: true });
      await tx.update(invoices).set({ voidedAt: new Date() }).where(eq(invoices.id, gone));
    });

    expect(await grouped("client")).toMatchObject([{ minutes: 240, earnedCents: 40000, invoicedCents: 10000 }]);
  });

  test("an owner sees everyone's hours by person", async () => {
    const { ws, owner, hour, grouped } = await setUp();
    const teammate = await d.join(ws.id, "member");
    await hour();
    await hour({ minutes: 120 }, teammate);

    expect(await grouped("person")).toMatchObject([
      { id: teammate, minutes: 120, color: null, name: expect.stringContaining("Person") },
      { id: owner.userId, minutes: 60, color: null },
    ]);
  });

  test("a member gets only their own hours, whatever the app believes about them", async () => {
    const { ws, owner, hour, grouped } = await setUp();
    const userId = await d.join(ws.id, "member");
    await hour();
    await hour({ minutes: 45 }, userId);
    const honest: Member = { ...owner, userId, role: "member", canManage: false };
    const forged: Member = { ...owner, userId };

    for (const who of [honest, forged]) {
      expect(await grouped("person", who)).toMatchObject([{ id: userId, minutes: 45 }]);
      expect(await grouped("client", who)).toMatchObject([{ minutes: 45, invoicedCents: 0 }]);
    }
    expect(await grouped("client", honest)).toMatchObject([{ earnedCents: 0, hourCents: 0 }]);
    const month = { from: "2026-12-01", to: "2026-12-31" };
    expect(await d.as(userId, (tx) => earnedByDay(tx, honest, month))).toEqual([]);
  });

  test("the hours of someone who has left still count, by person too", async () => {
    const { ws, hour, grouped } = await setUp();
    const gone = await d.join(ws.id, "member");
    await hour({ minutes: 45 }, gone);
    await d.db.update(profiles).set({ name: "Sam Reed" }).where(eq(profiles.id, gone));
    await d.db.delete(memberships).where(and(eq(memberships.workspaceId, ws.id), eq(memberships.userId, gone)));

    expect(await grouped("person")).toMatchObject([{ id: gone, name: "Sam Reed", minutes: 45 }]);
  });

  test("another workspace's hours stay out", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    await theirs.hour();

    expect(await mine.grouped("client")).toEqual([]);
  });
});

describe("what the address asks for", () => {
  test("the period and the grouping come from the address", () => {
    expect(reportAsked({ period: "last-month", by: "project" }, "2026-12-09")).toEqual({
      period: "last-month",
      by: "project",
      from: "2026-11-01",
      to: "2026-11-30",
    });
  });

  test("with nothing asked, or nonsense, it is this month by client", () => {
    const expected = { period: "this-month", by: "client", from: "2026-12-01", to: "2026-12-31" };
    expect(reportAsked({}, "2026-12-09")).toEqual(expected);
    expect(reportAsked({ period: "forever", by: ["client", "person"] }, "2026-12-09")).toEqual(expected);
  });
});

describe("the report as a spreadsheet", () => {
  const row: ReportRow = {
    id: "a",
    name: "Harbor Dental",
    detail: "",
    color: "sun",
    minutes: 750,
    billableMinutes: 600,
    earnedCents: 412050,
    invoicedCents: 100000,
    hourCents: 32964,
  };
  const owner = { by: "client", currency: "USD", canManage: true } as const;

  test("has the same figures as the page, in plain numbers", () => {
    expect(toCsv([row], owner)).toBe(
      "\uFEFFClient,Hours,Billable hours,Earned (USD),Invoiced (USD),Earned per hour (USD)\r\n" +
        "Harbor Dental,12:30,10:00,4120.50,1000.00,329.64\r\n",
    );
  });

  test("a project's row names its client", () => {
    const csv = toCsv([{ ...row, name: "Booking", detail: "Harbor Dental" }], { ...owner, by: "project" });
    expect(csv).toContain("Project,Client,Hours,");
    expect(csv).toContain("Booking,Harbor Dental,12:30,");
  });

  test("a member's spreadsheet says nothing about money", () => {
    const csv = toCsv([row], { ...owner, by: "person", canManage: false });
    expect(csv).toBe("\uFEFFPerson,Hours,Billable hours\r\nHarbor Dental,12:30,10:00\r\n");
  });

  test.each(["=1+1", "+1", "-1", "@SUM(A1)", "\t=1", "\r=1"])("a name starting like a formula, %j, is text", (name) => {
    const [, line] = toCsv([{ ...row, name }], owner).split("\r\n", 2);
    expect(line?.replace(/^"/, "").startsWith("'")).toBe(true);
  });

  test("commas, quotes and line breaks in a name stay inside its cell", () => {
    expect(toCsv([{ ...row, name: 'Smith, "Jo"\nand co' }], owner)).toContain('"Smith, ""Jo""\nand co",12:30');
    expect(toCsv([{ ...row, name: '=HYPERLINK("x")' }], owner)).toContain('"\'=HYPERLINK(""x"")",12:30');
  });

  test("with no time, it is only the column names", () => {
    expect(toCsv([], owner).split("\r\n")).toHaveLength(2);
  });
});
