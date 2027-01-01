import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { atWork, ME, only, toldWhy } from "@test/at-work";
import { creditInvoice } from "./credits";
import { billPrice, deleteDraft, draftInvoice, removeLine, saveLine } from "./drafts";
import { estimateSheetOf } from "./estimate-sheet";
import { billDeposit, startProject, takeDepositOff } from "./estimate-start";
import {
  answerEstimate,
  deleteEstimate,
  issueEstimate,
  listEstimates,
  newVersion,
  saveEstimate,
  type EstimateInput,
} from "./estimates";
import { cancelInvoice, issueInvoice } from "./invoices";
import { business, clients, estimateLines, estimates, invoiceLines, invoices, projects } from "./schema";

const NOW = new Date("2026-12-09T15:00:00Z");
const TODAY = "2026-12-09";

async function estimating() {
  const work = await atWork();
  const { run, clientId } = work;
  await run((tx) => tx.update(business).set({ name: "Pike Software", nextInvoice: 1042 }));
  const save = (more: Partial<EstimateInput> = {}) =>
    run((tx) =>
      saveEstimate(
        tx,
        ME,
        {
          id: null,
          clientId,
          title: "Spring menu",
          validUntil: "2027-01-15",
          note: "",
          lines: [
            { description: "Design", minutes: 8 * 60, rateCents: 11_000 },
            { description: "Photos", amountCents: 20_000 },
          ],
          ...more,
        },
        NOW,
      ),
    );
  const issue = (id: string) => run((tx) => issueEstimate(tx, ME, id, NOW));
  const answer = (id: string, said: "accepted" | "declined" | null) => run((tx) => answerEstimate(tx, id, said, NOW));
  const accepted = async (more: Partial<EstimateInput> = {}) => {
    const id = await save(more);
    await issue(id);
    await answer(id, "accepted");
    return id;
  };
  const deposit = (id: string, cents = 54_000) => run((tx) => billDeposit(tx, ME, id, cents, NOW));
  const takeOff = (id: string) => run((tx) => takeDepositOff(tx, ME, id, NOW));
  const send = (id: string) => run((tx) => issueInvoice(tx, ME, id, NOW));
  const cancel = (id: string) => run((tx) => cancelInvoice(tx, id, NOW));
  const credit = (id: string, netCents: number | null) =>
    run((tx) => creditInvoice(tx, ME, id, { netCents, reason: "Agreed" }, NOW));
  const price = (projectId: string) => run((tx) => billPrice(tx, ME, projectId));
  const begin = (id: string) => run((tx) => startProject(tx, ME, id, { name: "Menu", bills: "price" }, NOW));
  const amounts = async (invoiceId: string) =>
    (await run((tx) => tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId))))
      .sort((a, b) => a.position - b.position)
      .map((line) => line.amountCents);
  const sheet = async (id: string) => (await run((tx) => estimateSheetOf(tx, ME, id, NOW)))!;
  const list = (today = TODAY) => run((tx) => listEstimates(tx, today));
  const billing = { deposit, takeOff, send, cancel, credit, price, begin, amounts };
  return { ...work, ...billing, save, issue, answer, accepted, sheet, list };
}

describe("writing an estimate", () => {
  it("adds up hours at their rate and fixed amounts, in the order they were written", async () => {
    const { save, sheet } = await estimating();
    expect(await sheet(await save())).toMatchObject({
      state: "draft",
      number: 101,
      totalCents: 108_000,
      totalMinutes: 480,
      lines: [
        { description: "Design", minutes: 480, rateCents: 11_000, amountCents: 88_000 },
        { description: "Photos", minutes: null, rateCents: null, amountCents: 20_000 },
      ],
    });
  });

  it("keeps what was changed on a draft, and nothing of the lines before", async () => {
    const { save, sheet } = await estimating();
    const id = await save();
    await save({ id, title: "Summer menu", lines: [{ description: "All of it", amountCents: 90_000 }] });
    expect(await sheet(id)).toMatchObject({ title: "Summer menu", totalCents: 90_000 });
    expect((await sheet(id)).lines).toHaveLength(1);
  });

  it("needs a line", async () => {
    const { save } = await estimating();
    expect(await toldWhy(save({ lines: [] }))).toBe("Add at least one line.");
  });
});

describe("giving an estimate its number", () => {
  it("counts estimates by themselves and leaves the invoices' number alone", async () => {
    const { run, save, issue } = await estimating();
    expect([await issue(await save()), await issue(await save())]).toEqual([101, 102]);
    expect(only(await run((tx) => tx.select().from(business)))).toMatchObject({ nextEstimate: 103, nextInvoice: 1042 });
  });

  it("gives the same number again when asked twice", async () => {
    const { save, issue } = await estimating();
    const id = await save();
    expect([await issue(id), await issue(id)]).toEqual([101, 101]);
  });

  it("keeps the names as they were printed", async () => {
    const { run, save, issue, sheet } = await estimating();
    const id = await save();
    await issue(id);
    await run((tx) => tx.update(clients).set({ name: "Harbor Group" }));
    expect((await sheet(id)).to.name).toBe("Harbor");
  });

  it("is refused once the day it holds until has passed, when it is worth nothing, or from nobody", async () => {
    const { run, save, issue } = await estimating();
    expect(await toldWhy(issue(await save({ validUntil: "2026-12-08" })))).toMatch(/has passed/);
    expect(await toldWhy(issue(await save({ lines: [{ description: "Free", minutes: 60, rateCents: 0 }] })))).toBe(
      "This estimate comes to nothing. Add a line before you save its PDF.",
    );
    const id = await save();
    await run((tx) => tx.update(business).set({ name: "" }));
    expect(await toldWhy(issue(id))).toBe("Say who the estimate is from in Settings first.");
  });

  it("freezes everything on it, in the database itself", async () => {
    const { run, save, issue } = await estimating();
    const id = await save();
    await issue(id);
    const frozen = /has its number/;
    expect(await toldWhy(save({ id, title: "Other" }))).toMatch(frozen);
    expect(await toldWhy(run((tx) => deleteEstimate(tx, id)))).toMatch(frozen);
    expect(await toldWhy(run((tx) => tx.update(estimateLines).set({ description: "x" })))).toMatch(frozen);
    expect(await toldWhy(run((tx) => tx.delete(estimateLines)))).toMatch(frozen);
    expect(await toldWhy(run((tx) => tx.update(estimates).set({ note: "x" })))).toMatch(frozen);
    const line = { estimateId: id, position: 9, description: "More", amountCents: 1 };
    expect(await toldWhy(run((tx) => tx.insert(estimateLines).values(line)))).toMatch(frozen);
  });

  it("lets a draft be deleted", async () => {
    const { run, save, list } = await estimating();
    const id = await save();
    await run((tx) => deleteEstimate(tx, id));
    expect(await list()).toEqual([]);
  });
});

describe("what the client said", () => {
  it("can't be written on a draft", async () => {
    const { save, answer } = await estimating();
    expect(await toldWhy(answer(await save(), "accepted"))).toMatch(/Save its PDF first/);
  });

  it("is waiting, then run out after its last day, and a late yes still counts", async () => {
    const { save, issue, answer, list } = await estimating();
    const id = await save();
    await issue(id);
    expect((await list("2027-01-15"))[0]?.state).toBe("waiting");
    expect((await list("2027-01-16"))[0]?.state).toBe("expired");
    await answer(id, "accepted");
    expect((await list("2027-01-16"))[0]?.state).toBe("accepted");
  });

  it("can be taken back until something has come of it", async () => {
    const { run, accepted, answer, sheet } = await estimating();
    const id = await accepted();
    await answer(id, null);
    expect((await sheet(id)).state).toBe("waiting");
    await answer(id, "accepted");
    await run((tx) => startProject(tx, ME, id, { name: "Menu", bills: "price" }, NOW));
    expect(await toldWhy(answer(id, "declined"))).toMatch(/so the yes stays/);
  });
});

describe("a new version", () => {
  it("copies the lines to a draft, and replaces the old one once it has a number", async () => {
    const { run, save, issue, sheet, list } = await estimating();
    const old = await save();
    await issue(old);
    const id = await run((tx) => newVersion(tx, ME, old, NOW));
    expect(await sheet(id)).toMatchObject({ state: "draft", totalCents: 108_000, versionOf: { id: old, number: 101 } });
    expect((await sheet(old)).state).toBe("waiting");
    expect(await run((tx) => newVersion(tx, ME, old, NOW))).toBe(id);
    await issue(id);
    expect(await sheet(old)).toMatchObject({ state: "replaced", replacedBy: { id, number: 102 } });
    expect((await list()).map((row) => [row.number, row.state])).toEqual([
      [102, "waiting"],
      [101, "replaced"],
    ]);
  });
});

describe("what a yes starts", () => {
  it("is a project for the price agreed, made once", async () => {
    const { run, accepted } = await estimating();
    const id = await accepted();
    const start = () => run((tx) => startProject(tx, ME, id, { name: "Menu", bills: "price" }, NOW));
    const made = await start();
    expect(await start()).toBe(made);
    const [project] = await run((tx) => tx.select().from(projects).where(eq(projects.id, made)));
    expect(project).toMatchObject({ name: "Menu", fixedCents: 108_000, billable: false, budgetMinutes: null });
  });

  it("or a project by the hour, with the hours as its budget and the rate that was agreed", async () => {
    const { run, accepted } = await estimating();
    const id = await accepted();
    const made = await run((tx) => startProject(tx, ME, id, { name: "Menu", bills: "hours" }, NOW));
    const [project] = await run((tx) => tx.select().from(projects).where(eq(projects.id, made)));
    expect(project).toMatchObject({ billable: true, budgetMinutes: 480, rateCents: 11_000, fixedCents: null });
  });

  it("waits while the person bills in another currency than the estimate", async () => {
    const { run, accepted, list } = await estimating();
    const id = await accepted();
    const euros = { ...ME, currency: "EUR" };
    const start = run((tx) => startProject(tx, euros, id, { name: "Menu", bills: "price" }, NOW));
    expect(await toldWhy(start)).toBe(
      "The estimate is in USD, and you bill in EUR now. Set your currency back to USD in Settings first.",
    );
    expect(await list()).toHaveLength(1);
  });

  it("is nothing before the yes", async () => {
    const { run, save, issue } = await estimating();
    const id = await save();
    await issue(id);
    const start = run((tx) => startProject(tx, ME, id, { name: "Menu", bills: "price" }, NOW));
    expect(await toldWhy(start)).toBe("Mark the estimate accepted first.");
  });
});

describe("a deposit", () => {
  it("goes on the client's draft once, without bringing their hours with it", async () => {
    const { run, accepted, sheet, log } = await estimating();
    await log(2);
    const id = await accepted();
    const draft = await run((tx) => billDeposit(tx, ME, id, 54_000, NOW));
    expect(await run((tx) => tx.select().from(invoiceLines))).toMatchObject([
      { invoiceId: draft, description: "Deposit for Spring menu, estimate 101", amountCents: 54_000 },
    ]);
    expect((await sheet(id)).deposit).toEqual({
      cents: 54_000,
      invoiceId: draft,
      printedNumber: null,
      credited: "none",
    });
    expect(await toldWhy(run((tx) => billDeposit(tx, ME, id, 1_000, NOW)))).toMatch(/already/);
  });

  it("can be billed again when its line was taken off or its invoice canceled", async () => {
    const { run, accepted, sheet } = await estimating();
    const id = await accepted();
    const first = await run((tx) => billDeposit(tx, ME, id, 54_000, NOW));
    const line = only(await run((tx) => tx.select().from(invoiceLines)));
    await run((tx) => removeLine(tx, first, line.id));
    expect((await sheet(id)).deposit).toBeNull();
    const second = await run((tx) => billDeposit(tx, ME, id, 54_000, NOW));
    await run((tx) => issueInvoice(tx, ME, second, NOW));
    await run((tx) => cancelInvoice(tx, second, NOW));
    expect((await sheet(id)).deposit).toBeNull();
  });

  it("is never more than the estimate, or in another currency than the draft", async () => {
    const { run, accepted, clientId } = await estimating();
    const id = await accepted();
    expect(await toldWhy(run((tx) => billDeposit(tx, ME, id, 108_001, NOW)))).toMatch(/more than the whole/);
    await run((tx) => tx.insert(invoices).values({ clientId, currency: "EUR", termsDays: 14 }));
    expect(await toldWhy(run((tx) => billDeposit(tx, ME, id, 100, NOW)))).toMatch(
      /in USD and the draft invoice is in EUR/,
    );
  });

  it("is a part of the estimate, because all of it is the price itself", async () => {
    const { accepted, deposit } = await estimating();
    const id = await accepted();
    expect(await toldWhy(deposit(id, 108_000))).toBe(
      "That is the whole estimate, not a deposit. Make its project and bill the price instead.",
    );
    await deposit(id, 107_999);
  });

  it("comes off with the price, so the client pays the estimate once", async () => {
    const { run, accepted, begin, deposit, takeOff, send, price, amounts, sheet } = await estimating();
    await run((tx) => tx.update(business).set({ invoicePrefix: "INV-", invoiceDigits: 5 }));
    const id = await accepted();
    const project = await begin(id);
    const first = await deposit(id);
    const save = /Save the deposit's invoice as a PDF first/;
    expect(await toldWhy(takeOff(id))).toMatch(save);
    expect(await toldWhy(price(project))).toMatch(save);
    await send(first);
    const inEuros = run((tx) => billPrice(tx, { ...ME, currency: "EUR" }, project));
    expect(await toldWhy(inEuros)).toMatch(/in USD, and you bill in EUR now/);
    const last = await price(project);
    expect(await amounts(last)).toEqual([108_000, -54_000]);
    const lines = await run((tx) => tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, last)));
    expect(lines.map((line) => line.description)).toContain("Deposit already billed, invoice INV-01042");
    expect((await sheet(id)).depositOff).toMatchObject({ invoiceId: last });
    expect(await toldWhy(takeOff(id))).toMatch(/taken off an invoice already/);
    await run((tx) => deleteDraft(tx, last));
    expect(await amounts(await price(project))).toEqual([108_000, -54_000]);
  });

  it("isn't taken off again when that was done before the price was billed", async () => {
    const { accepted, begin, deposit, takeOff, send, price, amounts } = await estimating();
    const id = await accepted();
    const project = await begin(id);
    await send(await deposit(id));
    await takeOff(id);
    expect(await amounts(await price(project))).toEqual([-54_000, 108_000]);
  });

  it("is refused once the whole price is on an invoice", async () => {
    const { accepted, begin, deposit, price } = await estimating();
    const id = await accepted();
    await price(await begin(id));
    expect(await toldWhy(deposit(id))).toBe(
      "The whole price is on an invoice already, so there is no deposit to ask for.",
    );
  });

  it("stays billed while a numbered invoice takes it off, and frees a draft that does", async () => {
    const { accepted, begin, deposit, send, cancel, price, amounts, sheet } = await estimating();
    const id = await accepted();
    const project = await begin(id);
    const first = await deposit(id);
    await send(first);
    const last = await price(project);
    await send(last);
    expect(await toldWhy(cancel(first))).toBe(
      "The deposit on this invoice is taken off a later one. Cancel that one first.",
    );
    await cancel(last);
    const draft = await price(project);
    await cancel(first);
    expect(await amounts(draft)).toEqual([108_000]);
    expect(await sheet(id)).toMatchObject({ deposit: null, depositOff: null });
  });

  it("is taken off by hand once its invoice has a credit", async () => {
    const { accepted, begin, deposit, takeOff, send, credit, price, amounts } = await estimating();
    const id = await accepted();
    const project = await begin(id);
    const first = await deposit(id);
    await send(first);
    await credit(first, 10_000);
    expect(await toldWhy(takeOff(id))).toBe(
      "Invoice 1042 has a credit on it. Take off what is left of the deposit with a line you add to the draft yourself.",
    );
    expect(await amounts(await price(project))).toEqual([108_000]);
  });

  it("can't be credited as well as taken off, but the rest of its invoice can", async () => {
    const { run, accepted, clientId, log, begin, deposit, send, credit, price } = await estimating();
    const id = await accepted();
    const project = await begin(id);
    await log(1);
    const first = await run((tx) => draftInvoice(tx, ME, clientId));
    expect(await deposit(id)).toBe(first);
    await send(first);
    const last = await price(project);
    const onDraft = "Your draft takes off the deposit on this invoice. Take that line off the draft first.";
    expect(await toldWhy(credit(first, 10_001))).toBe(onDraft);
    expect(await toldWhy(credit(first, null))).toBe(onDraft);
    await credit(first, 10_000);
    await run((tx) => saveLine(tx, last, { description: "More", amountCents: 1_000 }));
    await send(last);
    expect(await toldWhy(credit(first, 1))).toBe(
      "The deposit on this invoice is taken off invoice 1044. Credit that one instead.",
    );
  });
});
