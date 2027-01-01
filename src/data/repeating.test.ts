import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { atWork, ME, only, toldWhy } from "../../test/at-work";
import { deleteDraft, draftInvoice } from "./drafts";
import { sheetOf } from "./invoice-sheet";
import { cancelInvoice, issueInvoice, listInvoices } from "./invoices";
import {
  billWhatIsDue,
  draftsMade,
  endRepeating,
  listRepeating,
  pauseRepeating,
  resumeRepeating,
  saveRepeating,
  type RepeatingInput,
} from "./repeating";
import { openWorkReport } from "./reports/open-work";
import { clients, invoiceLines, invoices, repeatingBills, repeatingRuns } from "./schema";
import { saveSettings } from "./settings";
import { unbilledByClient } from "./unbilled";

const at = (day: string) => new Date(`${day}T12:00:00Z`);
const SET_UP = at("2026-12-09");

let work: Awaited<ReturnType<typeof atWork>>;
beforeEach(async () => {
  work = await atWork();
  await work.run((tx) => saveSettings(tx, { name: "Pike Software" }));
});

const hosting = (more: Partial<RepeatingInput> = {}): RepeatingInput => ({
  id: null,
  clientId: work.clientId,
  lines: [{ description: "Hosting", amountCents: 5_000 }],
  withHours: false,
  endsOn: null,
  rhythm: { every: "month", dayOfMonth: 1 },
  ...more,
});
const save = (input: RepeatingInput, now = SET_UP) => work.run((tx) => saveRepeating(tx, ME, input, now));
const open = (day: string) => work.run((tx) => billWhatIsDue(tx, ME, at(day)));
const bills = () => work.run(listRepeating);
const drafts = async () =>
  (await work.run((tx) => listInvoices(tx, "2026-12-09"))).filter((invoice) => invoice.state === "draft");
const linesOf = async (id: string) =>
  (await work.run((tx) => sheetOf(tx, ME, id, SET_UP)))!.groups.flatMap((group) =>
    group.lines.map((line) => line.description),
  );

describe("a repeating bill", () => {
  it("makes a draft on the day it is due, and not before", async () => {
    await save(hosting());
    expect(only(await bills())).toMatchObject({ nextOn: "2027-01-01", amountCents: 5_000, standing: "running" });
    expect(await open("2026-12-31")).toBe(0);
    expect(await drafts()).toEqual([]);
    expect(await open("2027-01-01")).toBe(1);
    const draft = only(await drafts());
    expect(draft).toMatchObject({ totalCents: 5_000, number: null });
    expect(await linesOf(draft.id)).toEqual(["Hosting, January 2027"]);
    expect(only(await bills()).nextOn).toBe("2027-02-01");
  });

  it("is due by the person's own day", async () => {
    await save(hosting());
    const auckland = { ...ME, timezone: "Pacific/Auckland" };
    expect(await work.run((tx) => billWhatIsDue(tx, auckland, at("2026-12-31")))).toBe(1);
  });

  it("makes up each time that went by while the app was closed, once, and never again", async () => {
    await save(hosting());
    expect(await open("2027-03-10")).toBe(3);
    for (let i = 0; i < 3; i++) expect(await open("2027-03-10")).toBe(0);
    expect(await linesOf(only(await drafts()).id)).toEqual([
      "Hosting, January 2027",
      "Hosting, February 2027",
      "Hosting, March 2027",
    ]);
  });

  it("doesn't bill a time twice, even if its next day is put back", async () => {
    await save(hosting());
    await open("2027-02-01");
    await work.run((tx) => tx.update(repeatingBills).set({ nextOn: "2027-01-01" }));
    expect(await open("2027-02-01")).toBe(0);
    expect(only(await drafts()).totalCents).toBe(10_000);
    const again = work.run(async (tx) => {
      const run = (await tx.select().from(repeatingRuns))[0]!;
      await tx.insert(repeatingRuns).values({ billId: run.billId, dueOn: run.dueOn });
    });
    expect(await toldWhy(again)).toMatch(/already exists/);
  });

  it("doesn't come back when the draft it made is deleted or sent", async () => {
    await save(hosting());
    await open("2027-01-01");
    await work.run(async (tx) => deleteDraft(tx, (await draftsMade(tx))[0]!.id));
    expect(await open("2027-01-02")).toBe(0);
    await open("2027-02-01");
    await work.run(async (tx) => issueInvoice(tx, ME, (await draftsMade(tx))[0]!.id, at("2027-02-01")));
    expect(await work.run(draftsMade)).toEqual([]);
    expect(await open("2027-02-02")).toBe(0);
    await open("2027-03-01");
    expect(await drafts()).toHaveLength(1);
  });

  it("adds to the draft the client has, as two bills for one client do", async () => {
    await work.log(1, { note: "Site" });
    const id = await work.run((tx) => draftInvoice(tx, ME, work.clientId));
    await save(hosting());
    await save(
      hosting({
        lines: [{ description: "Domain", amountCents: 1_500 }],
        rhythm: { every: "year", nextOn: "2027-01-01" },
      }),
    );
    await open("2027-01-01");
    expect(only(await drafts()).id).toBe(id);
    expect(await linesOf(id)).toEqual(["Site", "Hosting, January 2027", "Domain, January 2027 to December 2027"]);
    expect(await work.run(draftsMade)).toEqual([{ id, clientName: "Harbor", totalCents: 16_500, currency: "USD" }]);
  });
});

describe("a repeating bill on an invoice that is canceled", () => {
  const sendAndCancel = async (day: string) => {
    const { id } = only(await drafts());
    await work.run((tx) => issueInvoice(tx, ME, id, at(day)));
    await work.run((tx) => cancelInvoice(tx, id, at(day)));
  };
  const draft = () => work.run((tx) => draftInvoice(tx, ME, work.clientId));
  const waiting = () => work.run(unbilledByClient);

  it("is ready to bill again, and comes back on the next draft as it was, once", async () => {
    await save(hosting());
    await open("2027-01-01");
    await work.run((tx) => tx.update(invoiceLines).set({ description: "Hosting and a domain", amountCents: 6_500 }));
    expect(await waiting()).toEqual([]);
    await sendAndCancel("2027-01-01");
    expect(await waiting()).toMatchObject([{ clientName: "Harbor", minutes: 0, repeats: 1, cents: 6_500 }]);
    const { open: old } = await work.run((tx) => openWorkReport(tx, ME, "2027-01-02"));
    expect(old).toMatchObject([{ date: "2027-01-01", cents: 6_500 }]);

    const again = await draft();
    expect(await linesOf(again)).toEqual(["Hosting and a domain"]);
    expect(await waiting()).toEqual([]);
    expect(await draft()).toBe(again);
    expect(await linesOf(again)).toHaveLength(1);

    await sendAndCancel("2027-01-02");
    expect(await linesOf(await draft())).toEqual(["Hosting and a domain"]);
  });

  it("comes back with the next time it is due, but not once that draft is deleted", async () => {
    await save(hosting());
    await open("2027-01-01");
    await sendAndCancel("2027-01-01");
    await open("2027-02-01");
    const { id } = only(await drafts());
    expect(await linesOf(id)).toEqual(["Hosting, January 2027", "Hosting, February 2027"]);
    await work.run((tx) => deleteDraft(tx, id));
    expect(await waiting()).toEqual([]);
    expect(await toldWhy(draft())).toBe("There is nothing to bill Harbor for yet.");
  });

  it("can still be billed after it was ended", async () => {
    const id = await save(hosting());
    await open("2027-01-01");
    await work.run((tx) => endRepeating(tx, id));
    await sendAndCancel("2027-01-01");
    expect(await linesOf(await draft())).toEqual(["Hosting, January 2027"]);
  });

  it("is never on two invoices that count, in the database itself", async () => {
    await save(hosting());
    await open("2027-01-01");
    const line = only(await work.run((tx) => tx.select().from(invoiceLines)));
    await work.run((tx) => issueInvoice(tx, ME, line.invoiceId, at("2027-01-01")));
    const twice = work.run(async (tx) => {
      const other = { clientId: work.clientId, currency: "USD", termsDays: 14 };
      const { id } = only(await tx.insert(invoices).values(other).returning());
      await tx.insert(invoiceLines).values({ ...line, id: crypto.randomUUID(), invoiceId: id });
    });
    expect(await toldWhy(twice)).toBe("That repeating bill is on an invoice already.");
  });
});

describe("a draft in another currency", () => {
  it("holds its own client's bill back until it is sent, and no other bill", async () => {
    const marsh = await work.run(async (tx) => only(await tx.insert(clients).values({ name: "Marsh" }).returning()));
    await work.log(1);
    const old = await work.run((tx) => draftInvoice(tx, ME, work.clientId));
    await save(hosting());
    await save(hosting({ clientId: marsh.id }));
    const euros = { ...ME, currency: "EUR" };
    const due = () => work.run((tx) => billWhatIsDue(tx, euros, at("2027-01-01")));
    expect(await due()).toBe(1);
    expect((await bills()).map((bill) => [bill.clientName, bill.nextOn])).toEqual([
      ["Harbor", "2027-01-01"],
      ["Marsh", "2027-02-01"],
    ]);
    await work.run((tx) => issueInvoice(tx, ME, old, at("2027-01-01")));
    expect(await due()).toBe(1);
    expect((await drafts()).map((draft) => [draft.client.name, draft.currency])).toEqual([
      ["Harbor", "EUR"],
      ["Marsh", "EUR"],
    ]);
  });
});

describe("the hours of the period", () => {
  const monthly = (more: Partial<RepeatingInput> = {}) => hosting({ lines: [], withHours: true, ...more });

  it("are those from before the day it is due that are on no invoice", async () => {
    await work.log(1, { note: "December", workDate: "2026-12-31" });
    await work.log(1, { note: "January", workDate: "2027-01-01" });
    await work.log(1, { note: "Free", workDate: "2026-12-30", billable: false });
    await save(monthly());
    await open("2027-01-05");
    expect(await linesOf(only(await drafts()).id)).toEqual(["December"]);
    await open("2027-02-01");
    expect(await linesOf(only(await drafts()).id)).toEqual(["December", "January"]);
  });

  it("make no draft when there are none, and that time is done with", async () => {
    await save(monthly());
    expect(await open("2027-01-01")).toBe(0);
    expect(await drafts()).toEqual([]);
    expect(only(await bills()).nextOn).toBe("2027-02-01");
  });
});

describe("changing one", () => {
  it("needs a line or the hours, and a day that can repeat", async () => {
    expect(await toldWhy(save(hosting({ lines: [] })))).toBe("Add a line, or choose to bill their hours.");
    expect(await toldWhy(save(hosting({ rhythm: { every: "week", nextOn: "2026-12-08" } })))).toMatch(
      /today or a later/,
    );
    expect(await toldWhy(save(hosting({ rhythm: { every: "year", nextOn: "2027-01-31" } })))).toMatch(/1 to 28/);
    await save(hosting({ rhythm: { every: "week", nextOn: "2026-12-31" } }));
  });

  it("keeps the month it is next due in when the day changes, so none is skipped or billed twice", async () => {
    const id = await save(hosting());
    await open("2027-01-01");
    await save(hosting({ id, rhythm: { every: "month", dayOfMonth: 15 } }), at("2027-01-02"));
    expect(only(await bills()).nextOn).toBe("2027-02-15");
    expect(await open("2027-01-20")).toBe(0);
  });

  it("changes its lines from the next time on", async () => {
    const id = await save(hosting());
    await open("2027-01-01");
    await save(hosting({ id, lines: [{ description: "Hosting", amountCents: 6_000 }] }), at("2027-01-02"));
    await open("2027-02-01");
    expect(only(await drafts()).totalCents).toBe(11_000);
  });

  it("says so when it is gone", async () => {
    expect(await toldWhy(save(hosting({ id: "gone" })))).toMatch(/isn't there any more/);
  });
});

describe("pausing and ending", () => {
  it("bills nothing while paused, nor afterwards for that time", async () => {
    const id = await save(hosting());
    await work.run((tx) => pauseRepeating(tx, id, SET_UP));
    expect(await open("2027-02-10")).toBe(0);
    expect(only(await bills()).standing).toBe("paused");
    await work.run((tx) => resumeRepeating(tx, ME, id, at("2027-02-10")));
    expect(only(await bills())).toMatchObject({ standing: "running", nextOn: "2027-03-01" });
    expect(await open("2027-02-10")).toBe(0);
  });

  it("stops after its last day, and what went by since isn't billed when it starts again", async () => {
    const id = await save(hosting({ endsOn: "2027-02-01" }));
    expect(await open("2027-05-10")).toBe(2);
    expect(only(await bills()).standing).toBe("ended");
    expect(await toldWhy(save(hosting({ id, endsOn: "2027-02-01" }), at("2027-05-10")))).toMatch(
      /before the next bill/,
    );
    await save(hosting({ id }), at("2027-05-10"));
    expect(await open("2027-05-10")).toBe(0);
    expect(only(await bills()).nextOn).toBe("2027-06-01");
  });

  it("never bills a time again when it starts again in the month it ended", async () => {
    const id = await save(hosting({ endsOn: "2027-01-31" }));
    await open("2027-01-01");
    expect(only(await bills()).standing).toBe("ended");
    await save(hosting({ id, rhythm: { every: "month", dayOfMonth: 20 } }), at("2027-01-15"));
    expect(only(await bills()).nextOn).toBe("2027-02-20");
    expect(await open("2027-01-31")).toBe(0);
  });

  it("leaves the drafts it made when it is ended", async () => {
    const id = await save(hosting());
    await open("2027-01-01");
    await work.run((tx) => endRepeating(tx, id));
    expect(await bills()).toEqual([]);
    expect(await drafts()).toHaveLength(1);
    expect(await open("2027-02-01")).toBe(0);
    expect(await work.run((tx) => tx.select().from(repeatingRuns).where(eq(repeatingRuns.billId, id)))).toEqual([]);
  });
});
