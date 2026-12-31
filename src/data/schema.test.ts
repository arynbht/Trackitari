import { is } from "drizzle-orm";
import { getTableConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import { expect, it } from "vitest";
import { memoryStore } from "./memory";
import * as schema from "./schema";

const tables = Object.values(schema)
  .filter((value) => is(value, SQLiteTable))
  .map((table) => getTableConfig(table as SQLiteTable));

it("names every table and column the data file has, and no others", async () => {
  const { run } = await memoryStore();
  const kept = await run("select name from sqlite_schema where type = 'table' order by name", []);
  expect(tables.map((table) => table.name).sort()).toEqual(kept.flat());
  for (const table of tables) {
    const columns = await run(`select name, "notnull", pk from pragma_table_info('${table.name}')`, []);
    const known = table.columns.map((c) => [c.name, Number(c.notNull), Number(c.primary)]);
    expect(known.sort(), table.name).toEqual(
      // SQLite says a whole-number key may be empty. It fills one in instead.
      columns.map(([name, notNull, key]) => [name, key ? 1 : notNull, key]).sort(),
    );
  }
});
