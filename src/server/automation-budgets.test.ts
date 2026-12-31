import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { testDatabase } from "@test/database";
import { projects, timeEntries } from "@/db/schema";
import { subjectsOf } from "./automations";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const BUDGET = {
  trigger: "project.budget",
  conditions: [{ field: "percent_used", is: "at_least", value: 80 }],
  action: "notify_me",
};

async function setUp(terms: Partial<typeof projects.$inferInsert>) {
  const ws = await d.workspace();
  const { id: workspaceId, owner: userId, projectId } = ws;
  await d.as(userId, (tx) => tx.update(projects).set(terms).where(eq(projects.id, projectId)));
  const log = (minutes: number, workDate: string) =>
    d.as(userId, (tx) => tx.insert(timeEntries).values({ workspaceId, userId, projectId, minutes, workDate }));
  const found = (day: string) =>
    d.as(userId, (tx) => subjectsOf(tx, workspaceId, BUDGET, new Date(`${day}T15:00:00Z`)));
  return { log, found };
}

test("a monthly budget starts over, and so does its warning", async () => {
  const { log, found } = await setUp({ budgetMinutes: 600, budgetEvery: "month" });
  await log(480, "2026-11-30");
  expect(await found("2026-12-09")).toEqual([]);
  await log(480, "2026-12-01");
  const [warning] = await found("2026-12-09");
  expect(warning?.key).toMatch(/:80:2026-12:notify_me$/);
  expect(warning?.label).toContain("8:00 of 10:00 a month used");
  expect(await found("2027-01-15")).toEqual([]);
});

test("a budget in dollars counts what the client is charged", async () => {
  const { log, found } = await setUp({ budgetCents: 100_000 });
  await log(480, "2026-12-08");
  expect((await found("2026-12-09"))[0]?.label).toContain("$800 of $1,000 used");
});
