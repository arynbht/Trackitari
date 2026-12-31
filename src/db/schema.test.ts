import { getTableColumns, getTableName, is, sql } from "drizzle-orm";
import { getViewConfig, PgTable } from "drizzle-orm/pg-core";
import { expect, test } from "vitest";
import { testDatabase } from "@test/database";
import * as schema from "./schema";

test("the TypeScript tables and the migrations name the same columns", async () => {
  const d = await testDatabase();
  const rows = await d.query<{ t: string; c: string }>(
    sql`select table_name as t, column_name as c from information_schema.columns where table_schema = 'public'`,
  );
  await d.close();
  const real = rows.map((r) => `${r.t}.${r.c}`).sort();
  const typed = Object.values(schema)
    .filter((x) => is(x, PgTable))
    .flatMap((table) => Object.values(getTableColumns(table)).map((c) => `${getTableName(table)}.${c.name}`));
  const view = Object.values(getViewConfig(schema.invoiceTotals).selectedFields).map(
    (c) => `invoice_totals.${(c as { name: string }).name}`,
  );
  expect([...typed, ...view].sort()).toEqual(real);
});

test("the sample workspace fills without breaking a rule", async () => {
  const [{ demoDb }, { DEMO_WORKSPACE_ID }] = await Promise.all([import("./demo/db"), import("./demo/cast")]);
  const db = await demoDb();
  const statuses = (await db.select().from(schema.invoiceTotals))
    .map((i) => `${i.number} ${i.status} ${i.totalCents}`)
    .sort();
  expect(statuses.slice(0, -3).every((line) => line.includes(" paid "))).toBe(true);
  expect(statuses.slice(-3)).toEqual(["INV-0038 overdue 94000", "INV-0039 paid 132000", "INV-0040 sent 95000"]);
  expect(await db.$count(schema.timeEntries)).toBeGreaterThan(300);
  expect(DEMO_WORKSPACE_ID).toHaveLength(36);
});
