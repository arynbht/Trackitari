import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { guessColumns, readRows, rowKeys, type GoodRow } from "@/domain/import-rows";
import { atWork, ME, only, toldWhy } from "@test/at-work";
import { monthsOf } from "./client-year";
import { draftInvoice } from "./drafts";
import { importClients } from "./import-clients";
import { importHours, listImports, previewImport, undoImport, type ImportRow } from "./imports";
import { issueInvoice } from "./invoices";
import { saveProject } from "./projects";
import { earnedReport } from "./reports/earned";
import { earnedAsked } from "./reports/grouping";
import { business, clients, contacts, invoiceLines, projects, timeEntries } from "./schema";
import { changeMany } from "./time-changes";
import { unbilledByClient } from "./unbilled";

const NOW = new Date("2026-12-09T15:00:00Z");
const HEADER = "Date,Client,Project,Notes,Hours,Start time,Billable?,Invoiced?,Rate".split(",");

/** The rows a file with these lines gives. */
function rowsOf(...lines: string[]): ImportRow[] {
  const cells = [HEADER, ...lines.map((line) => line.split(","))];
  const rows = readRows(cells, guessColumns(HEADER), { dayFirst: false }) as GoodRow[];
  const keys = rowKeys(rows);
  return rows.map((row, i) => ({ ...row, key: keys[i]! }));
}

const LINES = [
  "2026-10-01,Harbor,Website,Plans,2,9:00 AM,Yes,No",
  "2026-10-02,Marsh Bakery,Menu,Photos,1.5,,Yes,No",
  "2026-10-02,marsh bakery,Menu,Photos,1.5,,Yes,No",
];

async function importing() {
  const work = await atWork();
  const { run } = work;
  const bringIn = (rows: ImportRow[], allBilled = false) =>
    run((tx) => importHours(tx, ME, { fileName: "old.csv", rows, allBilled }, NOW));
  const entries = () => run((tx) => tx.select().from(timeEntries).orderBy(timeEntries.workDate));
  const undoLast = async () => {
    const [last] = await run((tx) => listImports(tx));
    await run((tx) => undoImport(tx, last!.id, NOW));
  };
  const names = async () => ({
    clients: (await run((tx) => tx.select().from(clients))).map((client) => client.name),
    projects: (await run((tx) => tx.select().from(projects))).map((project) => project.name),
  });
  return { ...work, bringIn, entries, undoLast, names };
}

describe("before anything is saved", () => {
  it("names the clients and projects it would add, once each, and saves nothing", async () => {
    const { run, entries } = await importing();
    expect(await run((tx) => previewImport(tx, rowsOf(...LINES)))).toEqual({
      newClients: ["Marsh Bakery"],
      newProjects: [
        { client: "Harbor", project: "Website" },
        { client: "Marsh Bakery", project: "Menu" },
      ],
      alreadyThere: [],
      notCharged: [],
    });
    expect(await entries()).toEqual([]);
  });

  it("knows which rows are for a project that isn't charged by the hour", async () => {
    const { run, bringIn } = await importing();
    await bringIn(rowsOf(...LINES));
    await run((tx) => tx.update(projects).set({ billable: false }).where(eq(projects.name, "Menu")));
    const { notCharged } = await run((tx) => previewImport(tx, rowsOf(...LINES)));
    expect(notCharged).toEqual([3, 4]);
  });
});

describe("the rates in a file", () => {
  const RATED = [
    "2026-10-01,Harbor,Website,Plans,2,,Yes,No,80",
    "2026-10-02,Harbor,Website,Photos,1,,Yes,Yes,95.50",
    "2026-10-03,Harbor,Website,Cover,1,,Yes,No,",
    "2026-10-04,Harbor,Website,Admin,1,,No,No,80",
  ];
  const rates = async (entries: () => Promise<{ rateCents: number }[]>) =>
    (await entries()).map(({ rateCents }) => rateCents);

  it("price its hours in place of the project's own rate, which the other rows get", async () => {
    const { run, bringIn, entries } = await importing();
    await bringIn(rowsOf(...RATED));
    expect(await rates(entries)).toEqual([8000, 9550, 10000, 10000]);
    expect(await run((tx) => unbilledByClient(tx))).toMatchObject([{ cents: 26000 }]);
  });

  it("stay when the rate here changes, and go on the invoice", async () => {
    const { run, bringIn, entries } = await importing();
    await bringIn(rowsOf(...RATED));
    await run((tx) => tx.update(business).set({ rateCents: 12000 }));
    expect(await rates(entries)).toEqual([8000, 9550, 10000, 10000]);
    const { clientId } = only(await run((tx) => unbilledByClient(tx)));
    await run((tx) => draftInvoice(tx, ME, clientId));
    const lines = await run((tx) => tx.select().from(invoiceLines));
    expect(lines.map((line) => line.amountCents).toSorted((a, b) => a - b)).toEqual([10000, 16000]);
  });

  it("aren't used for a project that isn't charged by the hour", async () => {
    const { run, bringIn, entries } = await importing();
    await bringIn(rowsOf("2026-09-01,Harbor,Website,Before,1"));
    await run((tx) => tx.update(projects).set({ billable: false }));
    await bringIn(rowsOf(...RATED));
    expect(await rates(entries)).toEqual(Array(5).fill(10000));
    expect((await entries()).slice(1).every((entry) => !entry.billable)).toBe(true);
  });
});

describe("bringing in hours", () => {
  it("adds the clients, the projects and every row, with its start", async () => {
    const { bringIn, entries, names } = await importing();
    expect(await bringIn(rowsOf(...LINES))).toEqual({ rows: 3, minutes: 300 });
    expect((await names()).clients).toEqual(["Harbor", "Marsh Bakery"]);
    const [first, second] = await entries();
    expect(first).toMatchObject({
      workDate: "2026-10-01",
      minutes: 120,
      note: "Plans",
      source: "import",
      startedAt: new Date("2026-10-01T09:00:00Z"),
      endedAt: new Date("2026-10-01T11:00:00Z"),
    });
    expect(second).toMatchObject({ startedAt: null, minutes: 90 });
  });

  it("gives each new client the colour fewest others have", async () => {
    const { run, bringIn } = await importing();
    await run((tx) => tx.update(clients).set({ color: "coral" }));
    await bringIn(rowsOf(...["Oak", "Ivy", "Elm"].map((name) => `2026-10-01,${name},Website,Plans,2,,Yes,No`)));
    await run((tx) =>
      importClients(
        tx,
        { fileName: "more.csv", rows: [{ name: "Ash", email: "", address: "", rateCents: null }] },
        NOW,
      ),
    );
    const colors = (await run((tx) => tx.select().from(clients))).map(({ name, color }) => [name, color]);
    expect(Object.fromEntries(colors)).toEqual({ Harbor: "coral", Oak: "sun", Ivy: "sky", Elm: "mint", Ash: "lilac" });
  });

  it("lists each file with the time still logged from it", async () => {
    const { run, bringIn, undoLast } = await importing();
    await bringIn(rowsOf(...LINES));
    expect(await run((tx) => listImports(tx))).toMatchObject([{ rowCount: 3, minutes: 300, undone: false }]);
    await undoLast();
    expect(await run((tx) => listImports(tx))).toMatchObject([{ rowCount: 3, minutes: 0, undone: true }]);
  });

  it("never brings the same row in twice, even after it was changed here", async () => {
    const { run, bringIn, entries } = await importing();
    await bringIn(rowsOf(...LINES));
    await run((tx) => tx.update(timeEntries).set({ note: "Reworded", minutes: 30 }));
    expect(await toldWhy(bringIn(rowsOf(...LINES)))).toBe("Every row in this file is here already.");
    const more = rowsOf(...LINES, "2026-10-03,Harbor,Website,Build,1,,Yes,No");
    expect(await bringIn(more)).toEqual({ rows: 1, minutes: 60 });
    expect(await entries()).toHaveLength(4);
  });

  it("passes over a row that was logged by hand, one for one", async () => {
    const { run, projectId, bringIn } = await importing();
    await run((tx) =>
      tx.insert(timeEntries).values({ projectId, workDate: "2026-10-02", minutes: 60, note: "Call", billable: true }),
    );
    const call = "2026-10-02,Harbor,General,Call,1,,Yes,No";
    const project = only(await run((tx) => tx.select().from(projects)));
    const rows = rowsOf(call, call).map((row) => ({ ...row, project: project.name }));
    expect((await run((tx) => previewImport(tx, rows))).alreadyThere).toEqual([2]);
    expect(await bringIn(rows)).toMatchObject({ rows: 1 });
  });

  it("takes a big file", async () => {
    const { bringIn } = await importing();
    const lines = Array.from({ length: 1000 }, (_, i) => `2026-10-01,Harbor,Website,Row ${i},0.5,,Yes,Yes`);
    expect(await bringIn(rowsOf(...lines))).toEqual({ rows: 1000, minutes: 30_000 });
  });
});

describe("hours billed before they came here", () => {
  it("are never unbilled, and can't be drafted, changed or deleted", async () => {
    const { run, clientId, bringIn } = await importing();
    await bringIn(rowsOf(LINES[0]!), true);
    expect(await run((tx) => unbilledByClient(tx))).toEqual([]);
    expect(await toldWhy(run((tx) => draftInvoice(tx, ME, clientId)))).toBeTruthy();
    expect(await run((tx) => tx.select().from(invoiceLines))).toEqual([]);
    expect(await toldWhy(run((tx) => tx.update(timeEntries).set({ minutes: 5 })))).toMatch(
      /billed before it came here/,
    );
    expect(await toldWhy(run((tx) => tx.delete(timeEntries)))).toMatch(/Undo its import/);
  });

  it("can be told row by row by the file itself", async () => {
    const { bringIn, entries } = await importing();
    await bringIn(
      rowsOf(LINES[0]!, "2026-10-05,Harbor,Website,Build,1,,Yes,Yes", "2026-10-06,Harbor,Website,Chat,1,,No,Yes"),
    );
    expect((await entries()).map((entry) => [entry.billable, entry.billedElsewhere])).toEqual([
      [true, false],
      [true, true],
      [false, true],
    ]);
  });

  it("stay billed behind a fixed price, whatever becomes of the price or the project they are on", async () => {
    const { run, clientId, projectId: hourly, bringIn, entries } = await importing();
    const logo = { id: null, clientId, name: "Logo", billable: false, rateCents: null, budgetMinutes: null };
    const projectId = await run((tx) => saveProject(tx, { ...logo, fixedCents: 50_000 }));
    await bringIn(rowsOf("2026-10-01,Harbor,Logo,Sketches,2,,Yes,Yes"));
    const old = only(await entries());
    const moved = run((tx) => changeMany(tx, [old.id], { kind: "project", projectId: hourly }));
    expect(await toldWhy(moved)).toMatch(/billed/);
    await run((tx) => saveProject(tx, { ...logo, id: projectId, billable: true, fixedCents: null }));
    expect(only(await entries())).toMatchObject({ billable: false, billedElsewhere: true });
    expect(await run((tx) => unbilledByClient(tx))).toEqual([]);
  });

  it("aren't money in the client's year or the reports when they weren't billable", async () => {
    const { run, clientId, bringIn } = await importing();
    await bringIn(rowsOf("2026-10-06,Harbor,Website,Chat,1,,No,Yes"));
    expect(await run((tx) => monthsOf(tx, clientId, "2026-12-09"))).toMatchObject([{ state: "free", cents: 0 }]);
    const asked = earnedAsked({ from: "2026-10-01", to: "2026-10-31" }, "2026-12-09");
    const report = await run((tx) => earnedReport(tx, ME, asked));
    expect(report.rows).toMatchObject([{ minutes: 60, earnedCents: 0, billedCents: 0 }]);
    expect(report.sheet.about.join(" ")).not.toContain("billed before you brought them in");
  });

  it("count as paid in the client's year", async () => {
    const { run, clientId, bringIn } = await importing();
    await bringIn(rowsOf(LINES[0]!), true);
    expect(JSON.stringify(await run((tx) => monthsOf(tx, clientId, "2026-12-09")))).toContain("paid");
  });
});

describe("undoing a file", () => {
  it("takes out its hours and everything it added, billed elsewhere or not", async () => {
    const { run, bringIn, entries, names, undoLast } = await importing();
    const before = await names();
    await bringIn(rowsOf(...LINES), true);
    await undoLast();
    expect(await entries()).toEqual([]);
    expect(await names()).toEqual(before);
    expect(only(await run((tx) => listImports(tx)))).toMatchObject({ fileName: "old.csv", undone: true, minutes: 0 });
    expect(await bringIn(rowsOf(...LINES))).toMatchObject({ rows: 3 });
  });

  it("keeps a client and a project that came to be used", async () => {
    const { run, bringIn, names, undoLast } = await importing();
    await bringIn(rowsOf(...LINES));
    const menu = only(await run((tx) => tx.select().from(projects).where(eq(projects.name, "Menu"))));
    await run((tx) => tx.insert(timeEntries).values({ projectId: menu.id, workDate: "2026-12-01", minutes: 60 }));
    await undoLast();
    expect((await names()).clients).toEqual(["Harbor", "Marsh Bakery"]);
    expect((await names()).projects).toContain("Menu");
    expect((await names()).projects).not.toContain("Website");
  });

  it("keeps a client with someone written down for them", async () => {
    const { run, bringIn, names, undoLast } = await importing();
    await bringIn(rowsOf(...LINES));
    const marsh = only(await run((tx) => tx.select().from(clients).where(eq(clients.name, "Marsh Bakery"))));
    await run((tx) => tx.insert(contacts).values({ clientId: marsh.id, name: "Front desk" }));
    await undoLast();
    expect((await names()).clients).toContain("Marsh Bakery");
  });

  it("is refused while some of it is on an invoice, and changes nothing", async () => {
    const { run, clientId, bringIn, entries, undoLast } = await importing();
    await bringIn(rowsOf(...LINES));
    await run((tx) => tx.update(business).set({ name: "Pike Software" }));
    const draft = await run((tx) => draftInvoice(tx, ME, clientId));
    await run((tx) => issueInvoice(tx, ME, draft, NOW));
    expect(await toldWhy(undoLast())).toMatch(/^1 of the 3 rows from this file is on an invoice/);
    expect(await entries()).toHaveLength(3);
  });
});

describe("bringing in clients", () => {
  const row = (name: string) => ({ name, email: "", address: "", rateCents: 9500 });

  it("adds the ones nobody has, each with a project, and can be undone", async () => {
    const { run, names, undoLast } = await importing();
    const before = await names();
    const add = () =>
      run((tx) => importClients(tx, { fileName: "clients.csv", rows: [row("harbor"), row("Marsh Bakery")] }, NOW));
    expect(await add()).toBe(1);
    expect((await names()).clients).toEqual(["Harbor", "Marsh Bakery"]);
    expect(await toldWhy(add())).toBe("You have every client in this file already.");
    await undoLast();
    expect(await names()).toEqual(before);
  });
});
