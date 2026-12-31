import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { testDatabase } from "@test/database";
import { projectAtWork, toldWhy } from "@test/project-work";
import { billedPrices, clients, projects, timeEntries } from "@/db/schema";
import { readView } from "@/domain/log-view";
import { saveClient } from "./clients";
import { draftInvoice, sendInvoice, voidInvoice } from "./invoices";
import { moneyOf } from "./project-page";
import { projectForm, projectsOf, saveProject, type ProjectInput } from "./projects";
import { logTotals } from "./time-log";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

async function setUp() {
  const at = await projectAtWork(d);
  const { clientId, projectId } = at.ws;
  const save = (more: Partial<ProjectInput> = {}) =>
    at.run((tx) =>
      saveProject(tx, at.owner, {
        id: projectId,
        clientId,
        name: "Project",
        rateCents: null,
        budgetMinutes: null,
        billable: true,
        ...more,
      }),
    );
  const project = async () => (await at.run((tx) => tx.select().from(projects))).find(({ id }) => id === projectId);
  return { ...at, save, project };
}

const typed = (fields: Record<string, unknown>) =>
  projectForm.safeParse({
    id: null,
    clientId: crypto.randomUUID(),
    name: "Booking",
    rate: "",
    budgetHours: "",
    billable: true,
    ...fields,
  });

describe("what the project window sends", () => {
  test("a code, a day, a budget and a price are read as they were typed", () => {
    const full = { code: " HAR-2 ", startsOn: "2026-11-09", budgetAmount: "5,000", budgetEvery: "month", price: "" };
    expect(typed(full).data).toMatchObject({
      code: "HAR-2",
      startsOn: "2026-11-09",
      budgetCents: 500000,
      budgetEvery: "month",
      fixedCents: null,
    });
    expect(typed({}).data).toMatchObject({ code: "", startsOn: null, budgetCents: null, fixedCents: null });
  });

  test("what can't be read is said in words", () => {
    const told = (fields: Record<string, unknown>) => typed(fields).error?.issues[0]?.message;
    expect(told({ price: "a lot" })).toBe("Enter the price as an amount, such as 1800.");
    expect(told({ budgetAmount: "0" })).toBe("Enter the budget as an amount, such as 5000.");
    expect(told({ startsOn: "soon" })).toBe("Choose the day it starts, or leave it empty.");
    expect(told({ clientId: "" })).toBe("Choose a client.");
  });
});

describe("how a project bills", () => {
  test("a price replaces the budget, and nothing on it is billable", async () => {
    const { save, project } = await setUp();
    await save({ fixedCents: 180000, budgetMinutes: 600 });
    expect(await project()).toMatchObject({ fixedCents: 180000, budgetMinutes: null, billable: false });
    await save({ fixedCents: null, billable: true, budgetCents: 500000, budgetEvery: "month" });
    expect(await project()).toMatchObject({ fixedCents: null, budgetCents: 500000, budgetEvery: "month" });
  });

  test("a price covers the time that was logged before it, except what is on an invoice", async () => {
    const { ws, owner, run, log, save } = await setUp();
    await log(1);
    const at = new Date("2026-12-09T15:00:00Z");
    const id = await run((tx) => draftInvoice(tx, owner, ws.clientId, at));
    expect(await toldWhy(save({ fixedCents: 180000 }))).toMatch(/on a draft invoice. Send that first/);
    await run((tx) => sendInvoice(tx, owner, id, at));
    await log(2);
    const billable = async () =>
      (await run((tx) => tx.select().from(timeEntries).orderBy(timeEntries.minutes))).map((row) => row.billable);
    await save({ fixedCents: 180000 });
    expect(await billable()).toEqual([true, false]);
  });

  test("time a price covered is billed by the hour again once the price goes", async () => {
    const { ws, owner, run, log, save } = await setUp();
    await log(1);
    await run((tx) => tx.update(timeEntries).set({ billable: false }));
    await log(2);
    await save({ fixedCents: 180000 });
    await log(3);
    await save({ fixedCents: null, billable: true });
    const rows = await run((tx) => tx.select().from(timeEntries).orderBy(timeEntries.minutes));
    // The first one was made not billable by hand, so it stays that way.
    expect(rows.map((row) => row.billable)).toEqual([false, true, true]);
    expect(await run((tx) => draftInvoice(tx, owner, ws.clientId, new Date("2026-12-09T15:00:00Z")))).toBeTruthy();
  });

  test("hours an invoice gave back are not waiting to be billed once there is a price", async () => {
    const { ws, owner, run, log, save } = await setUp();
    await log(1);
    const at = new Date("2026-12-09T15:00:00Z");
    const id = await run((tx) => draftInvoice(tx, owner, ws.clientId, at));
    await run((tx) => sendInvoice(tx, owner, id, at));
    await save({ fixedCents: 180000 });
    await run((tx) => voidInvoice(tx, owner, id, "Wrong", at));
    const [project] = await run((tx) => projectsOf(tx, owner, ws.clientId));
    expect(project).toMatchObject({ unbilledCents: 0 });
    expect(await run((tx) => moneyOf(tx, owner, project!))).toMatchObject({
      earnedCents: 0,
      openCents: 180000,
      waitingCents: 0,
    });
    const view = readView({}, "2026-12-09", true);
    expect(await run((tx) => logTotals(tx, owner, view))).toMatchObject({
      unbilledCents: 0,
      counts: { unbilled: 0, waiting: 0 },
    });
  });

  test("a price that is on an invoice stays as it is", async () => {
    const { ws, owner, run, save } = await setUp();
    await save({ fixedCents: 180000 });
    await run(async (tx) => {
      const at = new Date("2026-12-09T15:00:00Z");
      const invoiceId = await draftInvoice(tx, owner, ws.clientId, at, { emptyIsFine: true });
      await tx.insert(billedPrices).values({ workspaceId: ws.id, projectId: ws.projectId, invoiceId });
    });
    expect(await toldWhy(save({ fixedCents: 200000 }))).toBe(
      "The price is already on a draft invoice, so it can't change.",
    );
    expect(await toldWhy(save({ fixedCents: null }))).toMatch(/can't change/);
    await save({ fixedCents: 180000, name: "Renamed" });
  });

  test("a code belongs to one project, whatever the case", async () => {
    const { save } = await setUp();
    await save({ code: "HAR-1" });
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
});

test("a client's own rounding and need for a note are kept, and left alone when not given", async () => {
  const { ws, owner, run } = await setUp();
  const save = (more: object) =>
    run((tx) =>
      saveClient(tx, owner, {
        id: ws.clientId,
        name: "Harbor",
        email: "",
        address: "",
        color: "sun",
        rateCents: null,
        paymentTermsDays: null,
        firstProject: "",
        ...more,
      }),
    );
  const now = async () => (await run((tx) => tx.select().from(clients)))[0];
  await save({ roundMinutes: 15, noteRequired: true });
  await save({});
  expect(await now()).toMatchObject({ roundMinutes: 15, noteRequired: true });
  await save({ roundMinutes: null, noteRequired: false });
  expect(await now()).toMatchObject({ roundMinutes: null, noteRequired: false });
});
