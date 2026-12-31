import { eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { atWork, only, toldWhy } from "@test/at-work";
import { clientOf, projectForm, projectsOf, saveProject, setProjectArchived, type ProjectInput } from "./projects";
import { projects, timeEntries } from "./schema";
import { openProjects } from "./time";

const NOW = new Date("2026-12-09T15:00:00Z");

async function setUp() {
  const at = await atWork();
  const { run, clientId, projectId } = at;
  const save = (more: Partial<ProjectInput> = {}) =>
    run((tx) =>
      saveProject(tx, {
        id: projectId,
        clientId,
        name: "Project",
        rateCents: null,
        budgetMinutes: null,
        billable: true,
        ...more,
      }),
    );
  const project = () => run(async (tx) => only(await tx.select().from(projects).where(eq(projects.id, projectId))));
  const times = () => run((tx) => tx.select().from(timeEntries).orderBy(timeEntries.minutes));
  return { ...at, save, project, times, list: () => run((tx) => projectsOf(tx, clientId)) };
}

describe("a client's projects", () => {
  test("each says what was logged, what is left to bill, its rate and its budget", async () => {
    const { save, log, list } = await setUp();
    await save({ id: null, name: "Admin", rateCents: 9000, budgetMinutes: 600, billable: false });
    await log(1);
    await log(0.5);
    await log(1, { billable: false });
    await log(0, { minutes: null, startedAt: NOW });
    expect(await list()).toMatchObject([
      { name: "Admin", minutes: 0, budgetMinutes: 600, unbilledCents: 0, rateCents: 9000, billable: false },
      { name: "Project", minutes: 150, budgetMinutes: null, unbilledCents: 15000, rateCents: null, billable: true },
    ]);
  });

  test("an address that leads to no client finds nothing", async () => {
    const { run, clientId } = await setUp();
    expect(await run((tx) => clientOf(tx, clientId))).toMatchObject({ id: clientId, rateCents: 10000 });
    expect(await run((tx) => clientOf(tx, crypto.randomUUID()))).toBeNull();
    expect(await run((tx) => clientOf(tx, "not-a-client"))).toBeNull();
  });
});

describe("saving a project", () => {
  test("adds one, then changes its name, rate, budget and whether it is billed", async () => {
    const { list, save } = await setUp();
    const id = await save({ id: null, name: "Website", rateCents: 13000, budgetMinutes: 2400 });
    expect(await list()).toMatchObject([{ name: "Project" }, { id, rateCents: 13000, budgetMinutes: 2400 }]);
    await save({ id, name: "Shop", budgetMinutes: 90, billable: false });
    expect((await list())[1]).toMatchObject({ id, name: "Shop", rateCents: null, budgetMinutes: 90, billable: false });
  });

  test("a new rate leaves time already logged at the old one", async () => {
    const { save, log, times } = await setUp();
    await log(1);
    await save({ rateCents: 20000 });
    await log(2);
    expect((await times()).map((row) => row.rateCents)).toEqual([10000, 20000]);
  });

  test("a name belongs to one project of a client, and a code to one project of all, whatever the case", async () => {
    const { save } = await setUp();
    await save({ code: "HAR-1" });
    expect(await toldWhy(save({ id: null, name: "project" }))).toBe(
      "This client already has a project called Project.",
    );
    expect(await toldWhy(save({ id: null, name: "Another", code: "har-1" }))).toBe(
      "Project already uses the code HAR-1.",
    );
    await save({ code: "har-1" });
    await save({ id: null, name: "Another" });
    await save({ id: null, name: "And another" });
  });

  test("a change that says nothing about the code or the price leaves them", async () => {
    const { save, project } = await setUp();
    await save({ code: "HAR-1", startsOn: "2026-11-09", budgetCents: 500000 });
    await save({ name: "Renamed" });
    expect(await project()).toMatchObject({ code: "HAR-1", startsOn: "2026-11-09", budgetCents: 500000 });
  });

  test("an archived project leaves the time picker, and comes back when undone", async () => {
    const { run, projectId, list } = await setUp();
    await run((tx) => setProjectArchived(tx, projectId, true, NOW));
    expect(await run(openProjects)).toEqual([]);
    expect(await list()).toMatchObject([{ archived: true }]);
    await run((tx) => setProjectArchived(tx, projectId, false, NOW));
    expect(await run(openProjects)).toMatchObject([{ id: projectId }]);
  });
});

describe("a fixed price", () => {
  test("replaces the budget, and nothing on the project is billable", async () => {
    const { save, project } = await setUp();
    await save({ fixedCents: 180000, budgetMinutes: 600 });
    expect(await project()).toMatchObject({ fixedCents: 180000, budgetMinutes: null, billable: false });
    await save({ fixedCents: null, billable: true, budgetCents: 500000, budgetEvery: "month" });
    expect(await project()).toMatchObject({ fixedCents: null, budgetCents: 500000, budgetEvery: "month" });
  });

  test("covers the time logged before it, which is billed by the hour again once the price goes", async () => {
    const { save, log, times, list } = await setUp();
    const billable = async () => (await times()).map((row) => row.billable);
    await log(1, { billable: false });
    await log(2);
    await save({ fixedCents: 180000 });
    await log(3, { billable: false });
    expect(await billable()).toEqual([false, false, false]);
    expect(await list()).toMatchObject([{ unbilledCents: 0 }]);
    await save({ fixedCents: null });
    // The first one was made not billable by hand, so it stays that way.
    expect(await billable()).toEqual([false, true, true]);
  });
});

describe("the project form", () => {
  const typed = (fields: Record<string, unknown>) =>
    projectForm.safeParse({
      id: null,
      clientId: crypto.randomUUID(),
      name: " Website ",
      rate: "",
      budgetHours: "",
      billable: true,
      ...fields,
    });
  const told = (fields: Record<string, unknown>) => typed(fields).error?.issues[0]?.message;

  test("reads amounts as cents and hours as minutes, and empty as none", () => {
    expect(typed({}).data).toMatchObject({ name: "Website", rateCents: null, budgetMinutes: null, fixedCents: null });
    expect(typed({ rate: "95.50", budgetHours: "12.5" }).data).toMatchObject({ rateCents: 9550, budgetMinutes: 750 });
    expect(typed({ budgetHours: "1,200" }).data).toMatchObject({ budgetMinutes: 72000 });
    const full = { code: " HAR-2 ", startsOn: "2026-11-09", budgetAmount: "5,000", budgetEvery: "month", price: "" };
    expect(typed(full).data).toMatchObject({ code: "HAR-2", budgetCents: 500000, budgetEvery: "month" });
  });

  test("says in plain words what is wrong", () => {
    expect(told({ name: " " })).toBe("Enter the project's name.");
    expect(told({ rate: "a lot" })).toBe("Enter the hourly rate as an amount, such as 120 or 95.50.");
    expect(told({ price: "a lot" })).toBe("Enter the price as an amount, such as 1800.");
    expect(told({ budgetAmount: "0" })).toBe("Enter the budget as an amount, such as 5000.");
    expect(told({ startsOn: "soon" })).toBe("Choose the day it starts, or leave it empty.");
    expect(told({ clientId: "" })).toBe("Choose a client.");
    for (const budgetHours of ["0", "-3", "40:00", "soon", "0.001"]) {
      expect(told({ budgetHours })).toBe("Enter the budget as a number of hours, such as 40 or 12.5.");
    }
  });
});
