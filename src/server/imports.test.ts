import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { eq, sql } from "drizzle-orm";
import { first, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { billedTime, clients, imports, invoices, projects, timeEntries } from "@/db/schema";
import { messageFrom } from "./action";
import { importRows, listImports, previewImport, runImport, undoImport, type ImportRow } from "./imports";
import type { Member } from "./member";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

async function setUp() {
  const ws = await d.workspace("Acme");
  const member: Member = {
    userId: ws.owner,
    name: "Person",
    email: "",
    role: "owner",
    canManage: true,
    workspaceId: ws.id,
    workspaceName: "",
    currency: "USD",
    timezone: "America/New_York",
  };
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const bringIn = (rows: ImportRow[], fileName = "hours.csv") => run((tx) => runImport(tx, member, fileName, rows));
  const undo = (id: string) => run((tx) => undoImport(tx, member, id));
  const saved = () =>
    run(async (tx) => ({
      entries: await tx.select().from(timeEntries).where(eq(timeEntries.workspaceId, ws.id)),
      clients: await tx.select().from(clients).where(eq(clients.workspaceId, ws.id)),
      projects: await tx.select().from(projects).where(eq(projects.workspaceId, ws.id)),
      imports: await tx.select().from(imports).where(eq(imports.workspaceId, ws.id)),
    }));
  return { ws, member, run, bringIn, undo, saved };
}

const row = (values: Partial<ImportRow> = {}): ImportRow => ({
  line: 2,
  date: "2026-12-09",
  client: "Acme client",
  project: "Project",
  note: "Logo",
  minutes: 90,
  start: null,
  ...values,
});

async function refused(work: Promise<unknown>): Promise<string | null> {
  try {
    await work;
  } catch (error) {
    return messageFrom(error);
  }
  throw new Error("Expected a refusal, and it saved.");
}

describe("previewing a file", () => {
  test("matches names whatever their case, and says what it would add", async () => {
    const { member, run, saved } = await setUp();
    const preview = await run((tx) =>
      previewImport(tx, member, [
        row({ client: "ACME CLIENT", project: "project" }),
        row({ line: 3, project: "Website", minutes: 30 }),
        row({ line: 4, client: "Marsh", project: "Logo", minutes: 15 }),
        row({ line: 5, client: "marsh", project: "logo", minutes: 15 }),
      ]),
    );
    expect(preview).toEqual({
      count: 4,
      minutes: 150,
      newClients: ["Marsh"],
      newProjects: [
        { client: "Acme client", project: "Website" },
        { client: "Marsh", project: "Logo" },
      ],
      alreadyThere: [],
    });
    expect((await saved()).clients).toHaveLength(1);
  });

  test("points out the rows already there, one for each hour that is logged", async () => {
    const { member, run, bringIn } = await setUp();
    await bringIn([row()]);
    const preview = await run((tx) =>
      previewImport(tx, member, [
        row({ client: "acme CLIENT" }),
        row({ line: 3 }),
        row({ line: 4, note: "Other" }),
        row({ line: 5, minutes: 91 }),
        row({ line: 6, date: "2026-12-10" }),
      ]),
    );
    expect(preview.alreadyThere).toEqual([2]);
  });
});

describe("bringing a file in", () => {
  test("adds the hours at the project's rate, with the clients and projects it needs", async () => {
    const { ws, bringIn, saved } = await setUp();
    const id = await bringIn([
      row({ start: 540 }),
      row({ line: 3, client: "Marsh", project: "Logo" }),
      row({ line: 4, client: "MARSH", project: "logo", note: "More" }),
    ]);
    const now = await saved();
    expect(now.clients.map((c) => c.name).sort()).toEqual(["Acme client", "Marsh"]);
    expect(now.projects.map((p) => p.name).sort()).toEqual(["Logo", "Project"]);
    expect(now.entries).toHaveLength(3);
    const timed = now.entries.find((e) => e.startedAt)!;
    expect(timed).toMatchObject({
      userId: ws.owner,
      rateCents: 10000,
      billable: true,
      source: "import",
      sourceLabel: "From hours.csv",
      importId: id,
    });
    expect(timed.startedAt?.toISOString()).toBe("2026-12-09T14:00:00.000Z");
    expect(timed.endedAt?.toISOString()).toBe("2026-12-09T15:30:00.000Z");
    expect(now.imports).toMatchObject([{ id, fileName: "hours.csv", rowCount: 3, undoneAt: null }]);
  });

  test("adds nothing at all when one row in the middle is bad", async () => {
    const { bringIn, saved } = await setUp();
    const rows = [
      row({ client: "Marsh", project: "Logo" }),
      row({ line: 3, minutes: 2000 }),
      row({ line: 4, client: "Harbor" }),
    ];
    await expect(bringIn(rows)).rejects.toThrow();
    const now = await saved();
    expect(now.entries).toEqual([]);
    expect(now.clients).toHaveLength(1);
    expect(now.projects).toHaveLength(1);
    expect(now.imports).toEqual([]);
  });

  test("takes a file of 5,000 rows", async () => {
    const { bringIn, saved } = await setUp();
    await bringIn(Array.from({ length: 5000 }, (_, i) => row({ line: i + 2, note: `Row ${i}` })));
    expect((await saved()).entries).toHaveLength(5000);
  }, 60_000);

  test("is for owners and managers", async () => {
    const { ws, member, saved } = await setUp();
    const userId = await d.join(ws.id, "member");
    const honest: Member = { ...member, userId, role: "member", canManage: false };
    expect(await refused(d.as(userId, (tx) => runImport(tx, honest, "a.csv", [row()])))).toBe(
      "Only an owner or a manager can bring in a file.",
    );
    const forged: Member = { ...member, userId };
    expect(await refused(d.as(userId, (tx) => runImport(tx, forged, "a.csv", [row()])))).not.toBeNull();
    expect((await saved()).entries).toEqual([]);
  });

  test("reads no rate or person from the page, and at most 5,000 rows", () => {
    const sent = { ...row({ project: " " }), rateCents: 1, userId: "someone", workspaceId: "elsewhere" };
    expect(importRows.parse([sent])).toEqual([row({ project: "General" })]);
    expect(importRows.safeParse(Array.from({ length: 5001 }, () => row())).success).toBe(false);
    expect(importRows.safeParse([row({ client: " " })]).success).toBe(false);
    expect(importRows.safeParse([row({ date: "1969-12-31" })]).success).toBe(false);
    expect(importRows.safeParse([]).success).toBe(false);
  });
});

describe("undoing a file", () => {
  test("removes its hours, leaves other time, and marks it undone", async () => {
    const { member, run, bringIn, undo, saved } = await setUp();
    const keep = await bringIn([row({ note: "Keep" })], "keep.csv");
    const id = await bringIn([row(), row({ line: 3, client: "Marsh" })]);
    await undo(id);
    const now = await saved();
    expect(now.entries.map((e) => e.importId)).toEqual([keep]);
    expect(now.imports.find((i) => i.id === id)?.undoneAt).not.toBeNull();
    expect(now.clients).toHaveLength(2);
    const listed = await run((tx) => listImports(tx, member));
    expect(listed.map((i) => [i.fileName, i.rowCount, i.minutes, i.undoneAt !== null])).toEqual(
      expect.arrayContaining([
        ["keep.csv", 1, 90, false],
        ["hours.csv", 2, 0, true],
      ]),
    );
    expect(await refused(undo(id))).toBe("That file is already undone. Reload the page.");
  });

  /** Puts the first `count` imported hours on a new invoice. */
  async function invoice(setup: Awaited<ReturnType<typeof setUp>>, count: number) {
    const { ws, run } = setup;
    return run(async (tx) => {
      const made = first(
        await tx
          .insert(invoices)
          .values({ workspaceId: ws.id, clientId: ws.clientId, dueDate: sql`private.today() + 30` })
          .returning(),
      );
      const entries = await tx.select().from(timeEntries).where(eq(timeEntries.workspaceId, ws.id)).limit(count);
      await tx
        .insert(billedTime)
        .values(entries.map((e) => ({ workspaceId: ws.id, invoiceId: made.id, timeEntryId: e.id })));
      return made.id;
    });
  }

  test("refuses, saying how many, when some of its hours are on an invoice", async () => {
    const setup = await setUp();
    const id = await setup.bringIn([row(), row({ line: 3 }), row({ line: 4 })]);
    await invoice(setup, 2);
    expect(await refused(setup.undo(id))).toBe(
      "2 of the 3 rows from this file are on an invoice, so it can't be undone.",
    );
    const now = await setup.saved();
    expect(now.entries).toHaveLength(3);
    expect(now.imports[0]?.undoneAt).toBeNull();
  });

  test("refuses hours of a voided invoice too, which keeps its record", async () => {
    const setup = await setUp();
    const id = await setup.bringIn([row()]);
    const invoiceId = await invoice(setup, 1);
    await setup.run(async (tx) => {
      await tx.update(invoices).set({ number: "INV-1", sentAt: new Date() }).where(eq(invoices.id, invoiceId));
      await tx.update(invoices).set({ voidedAt: new Date() }).where(eq(invoices.id, invoiceId));
    });
    expect(await refused(setup.undo(id))).toBe(
      "1 of the 1 row from this file is on an invoice, so it can't be undone.",
    );
  });

  test("can't reach another workspace's file", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    const id = await theirs.bringIn([row()]);
    expect(await refused(mine.undo(id))).toBe("That file is already undone. Reload the page.");
    expect((await theirs.saved()).entries).toHaveLength(1);
  });
});
