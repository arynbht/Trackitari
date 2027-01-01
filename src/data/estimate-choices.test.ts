import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { atWork, ME, only, toldWhy } from "@test/at-work";
import { depositLeftOn } from "./deposits";
import { taxNotOn } from "./draft-tax";
import { billPrice, deleteDraft, draftInvoice, updateDraft } from "./drafts";
import { estimateSheetOf } from "./estimate-sheet";
import { billDeposit, startProject, takeDepositOff, type Bills } from "./estimate-start";
import {
  answerEstimate,
  issueEstimate,
  linesOf,
  listEstimates,
  newVersion,
  saveEstimate,
  type Agreed,
  type EstimateInput,
} from "./estimates";
import { cancelInvoice, issueInvoice } from "./invoices";
import { moneyOf, projectOf } from "./project-page";
import { openWorkReport } from "./reports/open-work";
import { numberedLines } from "./reports/numbered-lines";
import { business, estimateAgreed, estimateLines, estimates, invoiceLines, invoices, projects } from "./schema";
import { unbilledByClient } from "./unbilled";

const NOW = new Date("2026-12-09T15:00:00Z");

const DESIGN = { description: "Design", minutes: 10 * 60, toMinutes: 14 * 60, rateCents: 10_000 };
const PHOTOS = { description: "Photos", amountCents: 20_000 };
const WORDS = { description: "Words for each page", optional: true, amountCents: 30_000, toAmountCents: 40_000 };

/** $1,200 to $1,600 and $300 to $400 if they want the words, with tax at 8.25%. */
const FULL = { taxBasisPoints: 825, lines: [DESIGN, PHOTOS, WORDS] };

async function estimating() {
  const work = await atWork();
  const { run, clientId } = work;
  await run((tx) => tx.update(business).set({ name: "Pike Software", nextInvoice: 1042 }));
  const save = (more: Partial<EstimateInput> = {}) => {
    const input = { id: null, clientId, title: "Spring menu", validUntil: null, note: "", ...FULL, ...more };
    return run((tx) => saveEstimate(tx, ME, input, NOW));
  };
  const number = async (more: Partial<EstimateInput> = {}) => {
    const id = await save(more);
    await run((tx) => issueEstimate(tx, ME, id, NOW));
    return id;
  };
  /** What was agreed, by the words of each line. */
  const yes = (id: string, said: Agreed = {}) =>
    run(async (tx) => {
      const ids = new Map((await linesOf(tx, id)).map((line) => [line.description, line.id]));
      const agreed = Object.fromEntries(
        Object.entries(said).map(([words, value]): [string, number] => [ids.get(words)!, value]),
      );
      await answerEstimate(tx, id, "accepted", NOW, agreed);
    });
  const start = (id: string, bills: Bills) => run((tx) => startProject(tx, ME, id, { name: "Menu", bills }, NOW));
  const sheet = async (id: string) => (await run((tx) => estimateSheetOf(tx, ME, id, NOW)))!;
  const list = () => run((tx) => listEstimates(tx, "2026-12-09"));
  const project = async (id: string) => only(await run((tx) => tx.select().from(projects).where(eq(projects.id, id))));
  const draft = () => run((tx) => draftInvoice(tx, ME, clientId));
  const billed = (id: string) =>
    run(async (tx) => ({
      tax: only(await tx.select().from(invoices).where(eq(invoices.id, id))).taxBasisPoints,
      lines: (await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, id)))
        .sort((a, b) => a.position - b.position)
        .map((line) => [line.heading, line.description, line.amountCents]),
    }));
  return { ...work, save, number, yes, start, sheet, list, project, draft, billed };
}

describe("an estimate with a range, an optional line and tax", () => {
  it("adds up to a low and a high end, with tax on each and without the optional line", async () => {
    const { number, sheet, list } = await estimating();
    const id = await number();
    expect(await sheet(id)).toMatchObject({
      ...{ netCents: 120_000, netToCents: 160_000, taxCents: 9_900, taxToCents: 13_200 },
      ...{ totalCents: 129_900, totalToCents: 173_200, agreed: null },
    });
    expect(await list()).toMatchObject([{ totalCents: 129_900, totalToCents: 173_200 }]);
  });

  it("starts from the low end on a yes, and leaves out what nobody ticked", async () => {
    const { number, yes, sheet, list } = await estimating();
    const id = await number();
    await yes(id);
    expect((await sheet(id)).agreed).toMatchObject({ minutes: 600, netCents: 120_000, totalCents: 129_900 });
    expect(await list()).toMatchObject([{ totalCents: 129_900, totalToCents: 129_900 }]);
  });

  it("counts what was agreed in the price, and the optional line they took", async () => {
    const { number, yes, start, sheet, project } = await estimating();
    const id = await number();
    await yes(id, { Design: 12 * 60, "Words for each page": 35_000 });
    expect((await sheet(id)).agreed).toMatchObject({ minutes: 720, netCents: 175_000, totalCents: 189_438 });
    expect(await project(await start(id, "price"))).toMatchObject({ fixedCents: 175_000 });
  });

  it("gives a project by the hour the hours that were agreed", async () => {
    const { number, yes, start, project } = await estimating();
    const id = await number();
    await yes(id, { Design: 12 * 60 });
    expect(await project(await start(id, "hours"))).toMatchObject({ budgetMinutes: 720, rateCents: 10_000 });
  });

  it("keeps the paper as it was sent after a yes", async () => {
    const { number, yes, sheet } = await estimating();
    const id = await number();
    const { lines, totalCents, totalToCents } = await sheet(id);
    await yes(id, { Design: 12 * 60 });
    expect(await sheet(id)).toMatchObject({ lines, totalCents, totalToCents });
  });

  it("copies all of it to a new version", async () => {
    const { run, number, sheet } = await estimating();
    const old = await number();
    const copy = await sheet(await run((tx) => newVersion(tx, ME, old, NOW)));
    expect(copy).toMatchObject({ taxBasisPoints: 825, totalCents: 129_900, totalToCents: 173_200 });
    expect(copy.lines.map(({ optional, toMinutes, toAmountCents }) => [optional, toMinutes, toAmountCents])).toEqual([
      [false, 840, 140_000],
      [false, null, null],
      [true, null, 40_000],
    ]);
  });

  it("limits the deposit to what was agreed before tax", async () => {
    const { run, number, yes } = await estimating();
    const id = await number();
    await yes(id);
    expect(await toldWhy(run((tx) => billDeposit(tx, ME, id, 120_001, NOW)))).toMatch(/more than the whole/);
    expect(await toldWhy(run((tx) => billDeposit(tx, ME, id, 120_000, NOW)))).toMatch(/not a deposit/);
  });
});

describe("what the database holds about an estimate", () => {
  it("refuses a number for one that is all optional", async () => {
    const { number } = await estimating();
    expect(await toldWhy(number({ lines: [WORDS] }))).toMatch(/nothing without its optional lines/);
  });

  it("refuses a range that runs backwards, or hours that don't add up at its high end", async () => {
    const { run, save } = await estimating();
    await expect(save({ lines: [{ ...PHOTOS, toAmountCents: 20_000 }] })).rejects.toThrow();
    await expect(save({ lines: [{ ...DESIGN, toMinutes: 500 }] })).rejects.toThrow();
    await save();
    const wrong = { toMinutes: 700, toAmountCents: 1 };
    await expect(run((tx) => tx.update(estimateLines).set(wrong))).rejects.toThrow();
  });

  it("freezes the tax, the choices and the ranges with the number", async () => {
    const { run, number } = await estimating();
    await number();
    const frozen = /has its number/;
    expect(await toldWhy(run((tx) => tx.update(estimates).set({ taxBasisPoints: 0 })))).toMatch(frozen);
    expect(await toldWhy(run((tx) => tx.update(estimateLines).set({ optional: true })))).toMatch(frozen);
  });

  it("only takes an amount inside the range", async () => {
    const { number, yes, sheet } = await estimating();
    const id = await number();
    expect(await toldWhy(yes(id, { Design: 15 * 60 }))).toMatch(/not in the range/);
    expect(await toldWhy(yes(id, { Photos: 19_999 }))).toMatch(/not in the range/);
    expect((await sheet(id)).state).toBe("waiting");
  });

  it("refuses a yes that doesn't say what was agreed, and any change to it after the yes", async () => {
    const { run, number, yes } = await estimating();
    const id = await number();
    const bare = run((tx) => tx.update(estimates).set({ answer: "accepted", answeredAt: NOW }));
    expect(await toldWhy(bare)).toMatch(/Say what was agreed/);
    await yes(id);
    const stays = /What was agreed stays/;
    expect(await toldWhy(run((tx) => tx.update(estimateAgreed).set({ amountCents: 1 })))).toMatch(stays);
    expect(await toldWhy(run((tx) => tx.delete(estimateAgreed)))).toMatch(stays);
    const [words] = await run((tx) => tx.select().from(estimateLines).where(eq(estimateLines.optional, true)));
    const more = run((tx) => tx.insert(estimateAgreed).values({ lineId: words!.id, amountCents: 30_000 }));
    expect(await toldWhy(more)).toMatch(stays);
  });

  it("forgets what was agreed when the yes is taken back, and keeps it once something came of it", async () => {
    const { run, number, yes, start } = await estimating();
    const id = await number();
    await yes(id);
    await run((tx) => answerEstimate(tx, id, null, NOW));
    expect(await run((tx) => tx.select().from(estimateAgreed))).toEqual([]);
    await yes(id);
    await start(id, "price");
    expect(await toldWhy(yes(id, { Design: 700 }))).toBe(
      "This estimate has a project or a deposit already, so the yes stays.",
    );
  });
});

describe("the tax of an estimate on the invoice made from it", () => {
  it("comes with a deposit and with the price", async () => {
    const { run, number, yes, start, billed } = await estimating();
    const id = await number();
    await yes(id);
    const first = await run((tx) => billDeposit(tx, ME, id, 50_000, NOW));
    expect((await billed(first)).tax).toBe(825);
    await run((tx) => issueInvoice(tx, ME, first, NOW));
    const project = await start(id, "price");
    const last = await run((tx) => billPrice(tx, ME, project));
    expect(await billed(last)).toMatchObject({
      tax: 825,
      lines: [
        ["Menu", "Fixed price", 120_000],
        ["", "Deposit already billed, invoice 1042", -50_000],
      ],
    });
  });

  it("comes with the hours of its project", async () => {
    const { number, yes, start, log, draft, billed } = await estimating();
    const id = await number();
    await yes(id);
    await log(2, { projectId: await start(id, "hours") });
    expect((await billed(await draft())).tax).toBe(825);
  });

  it("isn't put on a draft that has other work on it without tax", async () => {
    const { run, number, yes, log, draft } = await estimating();
    await log(1);
    const open = await draft();
    const id = await number();
    await yes(id);
    const deposit = () => run((tx) => billDeposit(tx, ME, id, 50_000, NOW));
    expect(await toldWhy(deposit())).toBe(
      "Estimate 101 has tax at 8.25%, and the draft for this client has no tax. Change the tax on that draft, or send it first.",
    );
    const terms = { termsDays: 30, discountCents: 0, taxBasisPoints: 825, note: "" };
    await run((tx) => updateDraft(tx, open, terms));
    expect(await deposit()).toBe(open);
  });
});

describe("the tax of agreed work on a draft that is there already", () => {
  const begun = async () => {
    const work = await estimating();
    const id = await work.number();
    await work.yes(id);
    return { ...work, id, projectId: await work.start(id, "hours") };
  };
  const untaxed = { termsDays: 30, discountCents: 0, taxBasisPoints: 0, note: "" };

  it("isn't put on other work, and the draft says so", async () => {
    const { run, log, draft, billed, projectId } = await estimatingWithOther();
    const open = await draft();
    await log(2, { projectId });
    expect(await draft()).toBe(open);
    expect((await billed(open)).tax).toBe(0);
    expect(await run((tx) => taxNotOn(tx, open))).toEqual({ number: 101, taxBasisPoints: 825 });
  });

  const estimatingWithOther = async () => {
    const work = await estimating();
    await work.log(1);
    await work.draft();
    const id = await work.number();
    await work.yes(id);
    return { ...work, projectId: await work.start(id, "hours") };
  };

  it("doesn't come back with more hours once the person took it off", async () => {
    const { run, log, draft, billed, projectId } = await begun();
    await log(2, { projectId });
    const open = await draft();
    expect((await billed(open)).tax).toBe(825);
    expect(await run((tx) => taxNotOn(tx, open))).toBeNull();
    await run((tx) => updateDraft(tx, open, untaxed));
    await log(1, { projectId });
    expect((await billed(await draft())).tax).toBe(0);
    expect(await run((tx) => taxNotOn(tx, open))).toMatchObject({ number: 101 });
  });
});

describe("two versions that both got a yes", () => {
  const both = async () => {
    const work = await estimating();
    const { run, number, yes } = work;
    const old = await number();
    await yes(old);
    const id = await run((tx) => newVersion(tx, ME, old, NOW));
    await run((tx) => issueEstimate(tx, ME, id, NOW));
    await yes(id);
    return { ...work, old, id };
  };

  it("start one project, so the same work isn't billed twice", async () => {
    const { old, id, start } = await both();
    await start(old, "hours");
    expect(await toldWhy(start(id, "price"))).toBe(
      "Estimate 101 is another version of this one and has its project already. Change the price or the budget of that project instead.",
    );
  });

  it("bill one deposit, and the price it comes off is on the same version", async () => {
    const { run, old, id, start } = await both();
    await run((tx) => billDeposit(tx, ME, id, 50_000, NOW));
    const why = "Estimate 102 is another version of this one and has a deposit already. Go on from that one.";
    expect(await toldWhy(run((tx) => billDeposit(tx, ME, old, 40_000, NOW)))).toBe(why);
    expect(await toldWhy(start(old, "price"))).toBe(why);
    await start(id, "price");
  });
});

describe("fixed amounts agreed beside hours", () => {
  const mixed = async () => {
    const work = await estimating();
    const id = await work.number({ taxBasisPoints: 0 });
    await work.yes(id, { "Words for each page": 30_000 });
    return { ...work, id, projectId: await work.start(id, "hours") };
  };

  it("go on the bill by themselves, once, beside the hours", async () => {
    const { run, log, projectId, draft, billed, clientId } = await mixed();
    expect(await run(unbilledByClient)).toMatchObject([{ agreed: 2, minutes: 0, cents: 50_000 }]);
    await log(2, { projectId, note: "Sketches" });
    const open = await draft();
    const lines = [
      ["Menu", "Sketches", 20_000],
      ["Menu", "Photos", 20_000],
      ["Menu", "Words for each page", 30_000],
    ];
    expect(await billed(open)).toEqual({ tax: 0, lines });
    expect(await draft()).toBe(open);
    expect((await billed(open)).lines).toHaveLength(3);
    await run((tx) => issueInvoice(tx, ME, open, NOW));
    expect(await run(unbilledByClient)).toEqual([]);
    await run((tx) => cancelInvoice(tx, open, NOW));
    expect((await billed(await run((tx) => draftInvoice(tx, ME, clientId)))).lines).toEqual(lines);
  });

  it("count on the project's page, in the age of open work and under the project on an invoice", async () => {
    const { run, projectId, draft } = await mixed();
    const { project } = (await run((tx) => projectOf(tx, projectId)))!;
    expect(project.unbilledCents).toBe(50_000);
    expect(await run((tx) => moneyOf(tx, project))).toMatchObject({ openCents: 50_000 });
    expect((await run((tx) => openWorkReport(tx, ME, "2026-12-09"))).title).toBe("$500 is not billed yet.");
    const open = await draft();
    await run((tx) => issueInvoice(tx, ME, open, NOW));
    const lines = await run((tx) => numberedLines(tx, ME, undefined));
    expect(lines.map((line) => line.projectId)).toEqual([projectId, projectId]);
  });

  it("are refused a second time by the database itself, and for another client", async () => {
    const { run, draft } = await mixed();
    const open = await draft();
    const [line] = await run((tx) => tx.select().from(invoiceLines));
    const again = { invoiceId: open, position: 9, amountCents: 1, estimateLineId: line!.estimateLineId };
    expect(await toldWhy(run((tx) => tx.insert(invoiceLines).values(again)))).toMatch(/on an invoice already/);
    await run((tx) => deleteDraft(tx, open));
    const other = await run(async (tx) => {
      await tx.run(sql`insert into clients (id, name, created_at) values ('other', 'Other', '2026-12-09')`);
      const made = await tx.insert(invoices).values({ clientId: "other", currency: "USD", termsDays: 30 }).returning();
      return only(made).id;
    });
    const wrong = run((tx) => tx.insert(invoiceLines).values({ ...again, invoiceId: other }));
    expect(await toldWhy(wrong)).toMatch(/agreed with this client/);
  });

  it("have the draft say that their deposit is still to come off", async () => {
    const { run, number, yes, start, draft } = await estimating();
    const id = await number();
    await yes(id);
    const deposit = await run((tx) => billDeposit(tx, ME, id, 50_000, NOW));
    await run((tx) => issueInvoice(tx, ME, deposit, NOW));
    await start(id, "hours");
    const open = await draft();
    const left = () => run((tx) => depositLeftOn(tx, open));
    expect(await left()).toEqual({ printedNumber: "1042", credited: "none", estimate: 101 });
    await run((tx) => takeDepositOff(tx, ME, id, NOW));
    expect(await left()).toBeNull();
  });

  it("leave the draft when the project goes, or gets a price that has them in it", async () => {
    const { run, projectId, draft, billed, log } = await mixed();
    await log(1);
    const open = await draft();
    await run((tx) => tx.update(projects).set({ name: "New menu" }).where(eq(projects.id, projectId)));
    expect((await billed(open)).lines).toContainEqual(["New menu", "Photos", 20_000]);
    await run((tx) =>
      tx
        .update(projects)
        .set({ fixedCents: 90_000, budgetMinutes: null, billable: false })
        .where(eq(projects.id, projectId)),
    );
    expect((await billed(open)).lines).toHaveLength(1);
    await run((tx) => tx.update(projects).set({ fixedCents: null, billable: true }).where(eq(projects.id, projectId)));
    expect((await billed(await draft())).lines).toHaveLength(3);
    await run((tx) => tx.delete(projects).where(eq(projects.id, projectId)));
    expect((await billed(open)).lines).toHaveLength(1);
  });
});
