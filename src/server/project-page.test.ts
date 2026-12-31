import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { first, testDatabase } from "@test/database";
import { projectAtWork, toldWhy } from "@test/project-work";
import { automations, clients, expenses, invoiceLines, projectRates, projects, tasks } from "@/db/schema";
import { projectsWork } from "./budgets";
import { draftInvoice, sendInvoice } from "./invoices";
import { billPrice } from "./invoices-prices";
import { latestTime } from "./latest-time";
import { copyProject } from "./project-copy";
import { costsOf, moneyOf, peopleOn, projectOf, termsOf, warnsAt, workByWeek } from "./project-page";
import { personRates, savePersonRates } from "./rates";

const NOW = new Date("2026-12-09T15:00:00Z");
vi.mock("./clock", () => ({ now: () => NOW }));

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

type Agreed = Partial<typeof projects.$inferInsert>;

async function setUp(agreed: Agreed = {}) {
  const at = await projectAtWork(d);
  const { id: workspaceId, clientId, projectId } = at.ws;
  if (Object.keys(agreed).length) await at.run((tx) => tx.update(projects).set(agreed));
  const spend = (amountCents: number, billable = true) =>
    at.run((tx) =>
      tx.insert(expenses).values({
        workspaceId,
        userId: at.ws.owner,
        projectId,
        spentOn: "2026-12-01",
        description: "Text credits",
        amountCents,
        billable,
      }),
    );
  const bill = async () => {
    const id = await at.run((tx) => draftInvoice(tx, at.owner, clientId, NOW));
    return at.run((tx) => sendInvoice(tx, at.owner, id, NOW));
  };
  const work = async (who = at.owner) =>
    (await at.as(who, (tx) => projectsWork(tx, who, { projectId }))).get(projectId);
  const summary = async (who = at.owner) => {
    const found = await at.as(who, (tx) => projectOf(tx, who, projectId));
    if (!found) throw new Error("No project");
    return found.project;
  };
  return { ...at, workspaceId, clientId, projectId, spend, bill, work, summary };
}

describe("a project against its budget", () => {
  test("a budget in dollars counts billable time and what was spent for them", async () => {
    const { log, spend, work } = await setUp({ budgetCents: 100000 });
    await log(3);
    await log(5, { billable: false });
    await spend(4500);
    await spend(9900, false);
    expect(await work()).toMatchObject({ budget: { kind: "money", cents: 100000 }, minutes: 480, cents: 34500 });
  });

  test("a monthly one counts from the first of this month", async () => {
    const { log, work } = await setUp({ budgetMinutes: 240, budgetEvery: "month" });
    await log(3, { workDate: "2026-11-30" });
    await log(1, { workDate: "2026-12-01" });
    expect(await work()).toMatchObject({ minutes: 60, allMinutes: 240 });
  });

  test("a task needs money at the rate of whoever is on it", async () => {
    const { workspaceId, projectId, member, run, work } = await setUp({ budgetCents: 100000 });
    await run((tx) =>
      tx.insert(projectRates).values({ workspaceId, projectId, userId: member.userId, rateCents: 9500 }),
    );
    await run((tx) =>
      tx.insert(tasks).values([
        { workspaceId, projectId, name: "Hers", estimateMinutes: 60, assignedTo: member.userId, position: 0 },
        { workspaceId, projectId, name: "Nobody's", estimateMinutes: 60, position: 1 },
      ]),
    );
    expect((await work())?.tasks.map((task) => task.rateCents)).toEqual([9500, 10000]);
  });

  test("a member is told of no amount, however it bills", async () => {
    for (const agreed of [{ budgetCents: 100000 }, { fixedCents: 180000, billable: false }]) {
      const { log, work, summary, member } = await setUp({ ...agreed, rateCents: 12000 });
      await log(1, { userId: member.userId });
      expect(await work(member)).toMatchObject({ budget: { kind: "none" }, cents: 0, rateCents: 0 });
      expect(await summary(member)).toMatchObject({ rateCents: null, budgetCents: null, fixedCents: null });
    }
  });
});

describe("where a project's money is", () => {
  test("billed on an invoice, waiting for approval, or ready to bill", async () => {
    const { owner, member, log, spend, bill, run, summary } = await setUp();
    await log(2);
    await spend(4500);
    const number = await bill();
    await log(1);
    await log(4, { userId: member.userId });
    const project = await summary();
    expect(await run((tx) => moneyOf(tx, owner, project))).toMatchObject({
      earnedCents: 70000,
      spentCents: 4500,
      invoices: [{ number, cents: 24500 }],
      openCents: 10000,
      waitingCents: 40000,
    });
  });

  test("a fixed price is what there is to bill, and its hours are not", async () => {
    const { owner, log, run, summary } = await setUp({ fixedCents: 180000, billable: false });
    await log(2, { billable: false });
    const project = await summary();
    expect(await run((tx) => moneyOf(tx, owner, project))).toMatchObject({
      earnedCents: 0,
      openCents: 180000,
      priceIsOpen: true,
    });
  });

  test("a price that was changed on its draft counts as what the draft says", async () => {
    const { ws, owner, run, summary } = await setUp({ fixedCents: 90000, billable: false });
    const id = await run((tx) => billPrice(tx, owner, ws.projectId, new Date("2026-12-09T15:00:00Z")));
    await run((tx) => tx.update(invoiceLines).set({ amountCents: 50000 }).where(eq(invoiceLines.invoiceId, id)));
    const project = await summary();
    expect(await run((tx) => moneyOf(tx, owner, project))).toMatchObject({
      invoices: [{ invoiceId: id, cents: 50000 }],
      openCents: 0,
      priceIsOpen: false,
    });
  });

  test("latest time says where each entry stands, and how many there are", async () => {
    const { owner, projectId, member, log, bill, run, as } = await setUp();
    await log(1, { workDate: "2026-12-01" });
    const number = await bill();
    await log(2, { workDate: "2026-12-02" });
    await log(3, { workDate: "2026-12-03", userId: member.userId });
    await log(1, { workDate: "2026-12-04", billable: false });
    const all = await run((tx) => latestTime(tx, owner, { projectId }, 3));
    expect(all.count).toBe(4);
    expect(all.entries.map((entry) => entry.standing?.kind)).toEqual(["free", "waiting", "open"]);
    const { entries } = await run((tx) => latestTime(tx, owner, { projectId }, 9));
    expect(entries.at(-1)).toMatchObject({ standing: { kind: "sent", number }, cents: 10000, block: { billed: true } });
    const own = await as(member, (tx) => latestTime(tx, member, { projectId }, 9));
    expect(own).toMatchObject({ count: 1, entries: [{ cents: null, standing: null, block: { rateCents: 0 } }] });
  });
});

test("the picture adds up each person's week at each rate, and gives a member no rate", async () => {
  const { owner, member, projectId, log, run, as } = await setUp();
  await log(1, { workDate: "2026-12-07" });
  await log(2, { workDate: "2026-12-13" });
  await log(1, { workDate: "2026-12-14" });
  await log(4, { workDate: "2026-12-08", userId: member.userId });
  const weeks = await run((tx) => workByWeek(tx, owner, projectId, null));
  const mine = weeks.filter((row) => row.userId === owner.userId);
  expect(mine).toMatchObject([
    { week: "2026-12-07", minutes: 180, rateCents: 10000 },
    { week: "2026-12-14", minutes: 60, rateCents: 10000 },
  ]);
  expect(await run((tx) => workByWeek(tx, owner, projectId, "2026-12-14"))).toHaveLength(1);
  expect(await as(member, (tx) => workByWeek(tx, member, projectId, null))).toMatchObject([
    { userId: member.userId, minutes: 240, rateCents: 0 },
  ]);
});

test("who worked on it, with the rates their time was logged at", async () => {
  const { owner, member, projectId, log, run, as } = await setUp();
  await log(1, { userId: member.userId, billable: false });
  await log(2);
  const people = await run((tx) => peopleOn(tx, owner, projectId));
  expect(people).toMatchObject([
    { userId: owner.userId, minutes: 120, cents: 20000, rates: { low: 10000, high: 10000 } },
    { userId: member.userId, minutes: 60, cents: 0, rates: null },
  ]);
  expect(await as(member, (tx) => peopleOn(tx, member, projectId))).toEqual([]);
});

test("someone's rate on a project can be set, changed and taken away, and only a manager can", async () => {
  const { owner, member, projectId, log, run, as } = await setUp();
  const rate = async () =>
    (await run((tx) => personRates(tx, owner, projectId))).find((row) => row.userId === member.userId)?.rateCents;
  const set = (rateCents: number | null) =>
    run((tx) => savePersonRates(tx, owner, projectId, [{ userId: member.userId, rateCents }]));
  await set(9500);
  await set(9900);
  expect(await rate()).toBe(9900);
  expect(await log(1, { userId: member.userId })).toMatchObject({ rateCents: 9900 });
  await set(null);
  expect(await rate()).toBeNull();
  const raise = as(member, (tx) => savePersonRates(tx, member, projectId, [{ userId: member.userId, rateCents: 1 }]));
  expect(await toldWhy(raise)).toBe("Only an owner or a manager can change a rate.");
  const stranger = await d.person();
  const outside = run((tx) => savePersonRates(tx, owner, projectId, [{ userId: stranger, rateCents: 1 }]));
  expect(await toldWhy(outside)).toMatch(/isn't on your team/);
});

test("what it bills at, when it began, and what was spent", async () => {
  const { owner, member, projectId, log, spend, run, as } = await setUp();
  await log(1, { workDate: "2026-11-10" });
  await spend(4500);
  expect(await run((tx) => termsOf(tx, owner, projectId))).toEqual({
    rateCents: 10000,
    firstDay: "2026-11-10",
    estimate: null,
  });
  expect(await run((tx) => costsOf(tx, owner, projectId))).toMatchObject([
    { description: "Text credits", cents: 4500 },
  ]);
  expect(await as(member, (tx) => termsOf(tx, member, projectId))).toBeNull();
  expect(await as(member, (tx) => costsOf(tx, member, projectId))).toEqual([]);
});

test("the warning line is where an automation someone turned on would tell them", async () => {
  const { owner, workspaceId, run, summary } = await setUp({ budgetMinutes: 2400 });
  const project = await summary();
  const at = () => run((tx) => warnsAt(tx, owner, project));
  expect(await at()).toBeNull();
  await run((tx) =>
    tx.insert(automations).values({
      workspaceId,
      name: "Warn me at 80%",
      trigger: "project.budget",
      conditions: [{ field: "percent_used", is: "at_least", value: 80 }],
      action: "notify_me",
      enabled: true,
    }),
  );
  expect(await at()).toBe(1920);
  await run((tx) => tx.update(automations).set({ enabled: false }).where(eq(automations.workspaceId, workspaceId)));
  expect(await at()).toBeNull();
});

describe("a copy of a project", () => {
  test("has its settings, rates and tasks, and none of its time, costs or finished marks", async () => {
    const { owner, member, workspaceId, clientId, projectId, log, spend, run } = await setUp({
      budgetMinutes: 2400,
      rateCents: 12000,
      code: "HAR-2",
      startsOn: "2026-11-09",
    });
    await run((tx) =>
      tx.insert(projectRates).values({ workspaceId, projectId, userId: member.userId, rateCents: 9500 }),
    );
    await run((tx) =>
      tx.insert(tasks).values([
        { workspaceId, projectId, name: "B", estimateMinutes: 60, position: 1, doneAt: NOW },
        { workspaceId, projectId, name: "A", assignedTo: member.userId, position: 0 },
      ]),
    );
    await log(2);
    await spend(4500);
    const input = { projectId, clientId, name: "Second office", code: "" };
    const id = await run((tx) => copyProject(tx, owner, input));
    const [made] = await run((tx) => tx.select().from(projects).where(eq(projects.id, id)));
    expect(made).toMatchObject({ budgetMinutes: 2400, rateCents: 12000, code: "", startsOn: null, archivedAt: null });
    expect(await run((tx) => tx.select().from(projectRates).where(eq(projectRates.projectId, id)))).toMatchObject([
      { userId: member.userId, rateCents: 9500 },
    ]);
    const plan = await run((tx) => tx.select().from(tasks).where(eq(tasks.projectId, id)).orderBy(tasks.position));
    expect(plan.map((task) => [task.name, task.estimateMinutes, task.assignedTo, task.doneAt])).toEqual([
      ["A", null, member.userId, null],
      ["B", 60, null, null],
    ]);
    const work = await run((tx) => projectsWork(tx, owner, { projectId: id }));
    expect(work.get(id)).toMatchObject({ allMinutes: 0, cents: 0 });
  });

  test("leaves out someone who no longer works here", async () => {
    const { owner, member, workspaceId, clientId, projectId, run } = await setUp();
    await run((tx) =>
      tx.insert(tasks).values({ workspaceId, projectId, name: "A", assignedTo: member.userId, position: 0 }),
    );
    await run((tx) =>
      tx.insert(projectRates).values({ workspaceId, projectId, userId: member.userId, rateCents: 9500 }),
    );
    await d.query(sql`delete from public.memberships where user_id = ${member.userId}`);
    const id = await run((tx) => copyProject(tx, owner, { projectId, clientId, name: "Again", code: "" }));
    expect(first(await run((tx) => tx.select().from(tasks).where(eq(tasks.projectId, id)))).assignedTo).toBeNull();
    expect(await run((tx) => tx.select().from(projectRates).where(eq(projectRates.projectId, id)))).toEqual([]);
  });

  test("is refused for a member, a taken name, and another workspace's client", async () => {
    const { owner, member, clientId, projectId, run, as } = await setUp();
    const input = { projectId, clientId, name: "Again", code: "" };
    expect(await toldWhy(as(member, (tx) => copyProject(tx, member, input)))).toMatch(/Only an owner or a manager/);
    expect(await toldWhy(run((tx) => copyProject(tx, owner, { ...input, name: "project" })))).toMatch(/already/i);
    const other = await setUp();
    const across = run((tx) => copyProject(tx, owner, { ...input, clientId: other.clientId }));
    expect(await toldWhy(across)).toBe("That client isn't there. Reload the page.");
  });
});

test("another workspace's project, and an address that isn't one, are not found", async () => {
  const { owner, run } = await setUp();
  const other = await setUp();
  expect(await run((tx) => projectOf(tx, owner, other.projectId))).toBeNull();
  expect(await run((tx) => projectOf(tx, owner, "nonsense"))).toBeNull();
  expect(await run((tx) => tx.select().from(clients))).toHaveLength(1);
});
