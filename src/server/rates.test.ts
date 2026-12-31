import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { first, ownerOf, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { clients, projects, timeEntries, workspaces } from "@/db/schema";
import { saveClient } from "./clients";
import { draftInvoice } from "./invoices";
import { saveProject } from "./projects";
import { saveWorkspace } from "./settings";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

/** A workspace where nobody has set a rate, with an hour already logged at $0. */
async function setUp(projectRate: number | null = null) {
  const ws = await d.workspace();
  const member = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const log = () =>
    run((tx) =>
      tx.insert(timeEntries).values({
        workspaceId: ws.id,
        userId: ws.owner,
        projectId: ws.projectId,
        workDate: "2026-12-02",
        minutes: 60,
        source: "typed",
      }),
    );
  await run(async (tx) => {
    await tx.update(workspaces).set({ defaultRateCents: null }).where(eq(workspaces.id, ws.id));
    await tx.update(clients).set({ rateCents: null }).where(eq(clients.id, ws.clientId));
    await tx.update(projects).set({ rateCents: projectRate }).where(eq(projects.id, ws.projectId));
  });
  await log();
  const rates = async () => {
    const rows = await run((tx) => tx.select({ rate: timeEntries.rateCents }).from(timeEntries));
    return rows.map((row) => row.rate).sort((a, b) => a - b);
  };
  const setClientRate = async (rateCents: number) => {
    const { id, name, email, address, paymentTermsDays } = first(await run((tx) => tx.select().from(clients)));
    await run((tx) =>
      saveClient(tx, member, { id, name, color: "sun", email, address, paymentTermsDays, rateCents, firstProject: "" }),
    );
  };
  const setProjectRate = async (rateCents: number) => {
    const { id, clientId, name, billable } = first(await run((tx) => tx.select().from(projects)));
    await run((tx) => saveProject(tx, member, { id, clientId, name, billable, rateCents, budgetMinutes: null }));
  };
  const setUsualRate = (defaultRateCents: number) => run((tx) => saveWorkspace(tx, member, { defaultRateCents }));
  return { ws, member, run, log, rates, setClientRate, setProjectRate, setUsualRate };
}

test.each(["setClientRate", "setProjectRate", "setUsualRate"] as const)(
  "hours logged before there was a rate take the first one (%s)",
  async (set) => {
    const at = await setUp();
    expect(await at.rates()).toEqual([0]);
    await at[set](9000);
    expect(await at.rates()).toEqual([9000]);
    await at[set](12000);
    expect(await at.rates()).toEqual([9000]);
  },
);

test("a project that is free on purpose stays free", async () => {
  const { rates, setClientRate, setProjectRate } = await setUp(0);
  await setClientRate(9000);
  expect(await rates()).toEqual([0]);
  await setProjectRate(9000);
  expect(await rates()).toEqual([0]);
});

test("hours already on an invoice keep what the invoice says", async () => {
  const { ws, member, run, log, rates, setClientRate } = await setUp();
  await run((tx) => draftInvoice(tx, member, ws.clientId, new Date("2026-12-09T15:00:00Z")));
  await log();
  await setClientRate(9000);
  expect(await rates()).toEqual([0, 9000]);
});

test("hours that aren't billable take the first rate too, so they have one if they are billed later", async () => {
  const { run, rates, setClientRate } = await setUp();
  await run((tx) => tx.update(timeEntries).set({ billable: false }));
  await setClientRate(9000);
  expect(await rates()).toEqual([9000]);
});
