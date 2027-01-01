import { beforeEach, describe, expect, it } from "vitest";
import { atWork, ME, only, toldWhy } from "../../test/at-work";
import { creditInvoice } from "./credits";
import { draftInvoice } from "./drafts";
import { addPayment, cancelInvoice, issueInvoice } from "./invoices";
import { invoicesToRemind, noteReminded, whatWaits } from "./reminders";
import { saveSettings } from "./settings";

const at = (day: string) => new Date(`${day}T12:00:00Z`);

let work: Awaited<ReturnType<typeof atWork>>;
beforeEach(async () => {
  work = await atWork();
  await work.run((tx) => saveSettings(tx, { name: "Pike Software", paymentTermsDays: 7 }));
});

const waits = (day: string) => work.run((tx) => whatWaits(tx, ME, at(day)));

describe("an invoice to remind about", () => {
  let id = "";
  beforeEach(async () => {
    await work.log(1);
    id = await work.run((tx) => draftInvoice(tx, ME, work.clientId));
    // Due on December 16.
    await work.run((tx) => issueInvoice(tx, ME, id, at("2026-12-09")));
  });
  const remind = async (day: string) => (await work.run((tx) => invoicesToRemind(tx, ME, at(day))))[0]?.next;
  const write = (kind: "soon" | "first" | "second" | "last", day: string) =>
    work.run((tx) => noteReminded(tx, id, kind, at(day)));

  it("is one that is nearly due or late, and not before", async () => {
    expect(await remind("2026-12-12")).toBeUndefined();
    expect(await remind("2026-12-13")).toEqual({ kind: "soon", ready: true });
    expect(await remind("2026-12-17")).toEqual({ kind: "first", ready: true });
  });

  it("goes from the first to the second to the last, a week apart", async () => {
    await write("first", "2026-12-17");
    expect(await remind("2026-12-18")).toEqual({ kind: "second", ready: false });
    expect(await remind("2026-12-24")).toEqual({ kind: "second", ready: true });
    await write("second", "2026-12-24");
    expect(await remind("2026-12-31")).toEqual({ kind: "last", ready: true });
    const [row] = await work.run((tx) => invoicesToRemind(tx, ME, at("2026-12-31"), id));
    expect(row?.written).toEqual([
      { kind: "first", on: "2026-12-17" },
      { kind: "second", on: "2026-12-24" },
    ]);
  });

  it("isn't one that is paid, credited, canceled or a draft", async () => {
    await work.run((tx) =>
      addPayment(tx, ME, id, { amountCents: 4_000, receivedOn: "2026-12-10", note: "" }, at("2026-12-10")),
    );
    expect((await waits("2026-12-20")).invoices).toHaveLength(1);
    await work.run((tx) => creditInvoice(tx, ME, id, { netCents: 6_000, reason: "Less" }, at("2026-12-10")));
    expect((await waits("2026-12-20")).invoices).toEqual([]);

    await work.log(1);
    const other = await work.run((tx) => draftInvoice(tx, ME, work.clientId));
    expect((await waits("2026-12-20")).invoices).toEqual([]);
    expect(await toldWhy(work.run((tx) => noteReminded(tx, other, "first", at("2026-12-20"))))).toMatch(/was sent/);
    await work.run((tx) => issueInvoice(tx, ME, other, at("2026-12-09")));
    await work.run((tx) => cancelInvoice(tx, other, at("2026-12-10")));
    expect((await waits("2026-12-20")).invoices).toEqual([]);
    expect(await toldWhy(work.run((tx) => noteReminded(tx, other, "first", at("2026-12-20"))))).toMatch(/was sent/);
  });

  it("is left out when that is turned off", async () => {
    await work.run((tx) => saveSettings(tx, { remindInvoices: false }));
    expect((await waits("2026-12-20")).invoices).toEqual([]);
  });
});

describe("the end of the month", () => {
  it("counts the hours up to its last day that are on no invoice and no draft", async () => {
    await work.log(2, { workDate: "2026-11-30" });
    await work.log(1, { workDate: "2026-12-31" });
    await work.log(5, { workDate: "2027-01-01" });
    await work.log(3, { workDate: "2026-12-01", billable: false });
    expect((await waits("2026-12-30")).monthEnd).toBeNull();
    expect((await waits("2026-12-31")).monthEnd).toEqual({
      lastDay: "2026-12-31",
      over: false,
      minutes: 180,
      cents: 30_000,
    });
    expect((await waits("2027-01-03")).monthEnd).toMatchObject({ over: true, minutes: 180 });
    await work.run((tx) => draftInvoice(tx, ME, work.clientId));
    expect((await waits("2027-01-03")).monthEnd).toBeNull();
  });

  it("is left out when that is turned off", async () => {
    await work.log(1, { workDate: "2026-12-10" });
    await work.run((tx) => saveSettings(tx, { remindMonthEnd: false }));
    expect((await waits("2026-12-31")).monthEnd).toBeNull();
  });
});

describe("a working day with no time", () => {
  // December 9, 2026 is a Wednesday, and 14 the Monday after.
  it("is the last one before today, for someone who logged before", async () => {
    expect((await waits("2026-12-10")).noTimeOn).toBeNull();
    await work.log(1, { workDate: "2026-12-09" });
    expect((await waits("2026-12-10")).noTimeOn).toBeNull();
    expect((await waits("2026-12-11")).noTimeOn).toBe("2026-12-10");
    expect((await waits("2026-12-14")).noTimeOn).toBe("2026-12-11");
    await work.log(1, { workDate: "2026-12-11" });
    expect((await waits("2026-12-14")).noTimeOn).toBeNull();
  });

  it("isn't a day off, a day they never work, or asked about when that is turned off", async () => {
    await work.log(1, { workDate: "2026-12-09" });
    await work.run((tx) => saveSettings(tx, { dayOff: "2026-12-10" }));
    expect((await waits("2026-12-11")).noTimeOn).toBeNull();
    await work.run((tx) => saveSettings(tx, { dayOff: null, workDays: "123" }));
    expect((await waits("2026-12-11")).noTimeOn).toBeNull();
    await work.run((tx) => saveSettings(tx, { workDays: "12345", remindNoTime: false }));
    expect((await waits("2026-12-11")).noTimeOn).toBeNull();
  });

  it("keeps the days of the week it was given", async () => {
    await expect(work.run((tx) => saveSettings(tx, { workDays: "018" }))).rejects.toThrow();
    expect(only([await waits("2026-12-10")]).drafts).toEqual([]);
  });
});
