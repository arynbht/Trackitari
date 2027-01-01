import initSqlJs, { type Database } from "sql.js";
import { expect, test } from "vitest";
import base from "../../migrations/0001_base.sql?raw";
import moneyAndTools from "../../migrations/0002_money_and_tools.sql?raw";
import expensesAndFiles from "../../migrations/0003_expenses_and_files.sql?raw";
import creditsAndRepeats from "../../migrations/0004_credits_and_repeats.sql?raw";
import estimatesAndImports from "../../migrations/0005_estimates_and_imports.sql?raw";
import targetsAndAgreed from "../../migrations/0006_targets_choices_and_agreed.sql?raw";

const DAY = "2026-12-01T00:00:00.000Z";

const estimate = (number: number, answer: string, project: string) => `
  insert into estimates (id, client_id, title, currency, created_at) values ('e${number}', 'c', 'Menu', 'USD', '${DAY}');
  insert into estimate_lines (id, estimate_id, position, description, minutes, rate_cents, amount_cents)
    values ('h${number}', 'e${number}', 0, 'Design', 50, 9999, 8333);
  insert into estimate_lines (id, estimate_id, position, description, amount_cents)
    values ('f${number}', 'e${number}', 1, 'Photos', 20000);
  update estimates set number = ${number}, issue_date = '2026-12-01', from_name = 'Pike', to_name = 'Harbor',
    issued_at = '${DAY}' where id = 'e${number}';
  update estimates set answer = ${answer}, answered_at = iif(${answer} is null, null, '${DAY}'), project_id = ${project}
    where id = 'e${number}';`;

const draft = (id: string, client: string, discount: number, ...amounts: number[]) => `
  insert into clients (id, name, color, created_at) values ('${client}', '${client}', 'sun', '${DAY}');
  insert into invoices (id, client_id, currency, terms_days, created_at) values ('${id}', '${client}', 'USD', 14, '${DAY}');
  ${amounts.map((cents, at) => `insert into invoice_lines (id, invoice_id, position, heading, description, amount_cents) values ('${id}${at}', '${id}', ${at}, '', 'Work', ${cents});`).join("\n")}
  update invoices set discount_cents = ${discount} where id = '${id}';`;

/** Estimates in every state, drafts with every kind of discount and a numbered invoice, as the version before kept them. */
async function filled() {
  const { Database } = await initSqlJs();
  const db = new Database();
  db.run("pragma foreign_keys = on");
  for (const sql of [base, moneyAndTools, expensesAndFiles, creditsAndRepeats, estimatesAndImports]) db.exec(sql);
  db.exec(`
    update business set day_off = '2026-11-30';
    insert into clients (id, name, color, created_at) values ('c', 'Harbor', 'sun', '${DAY}');
    insert into projects (id, client_id, name, created_at) values ('hourly', 'c', 'Hourly', '${DAY}');
    insert into projects (id, client_id, name, billable, fixed_cents, created_at)
      values ('priced', 'c', 'Priced', 0, 28333, '${DAY}');
    ${estimate(101, "null", "null")}
    ${estimate(102, "'declined'", "null")}
    ${estimate(103, "'accepted'", "null")}
    ${estimate(104, "'accepted'", "'hourly'")}
    ${estimate(105, "'accepted'", "'priced'")}
    ${draft("large", "Too large", 12000, 5000, 4000)}
    ${draft("whole", "All of it", 5000, 5000)}
    ${draft("small", "Small", 100, 5000)}
    ${draft("below", "Below nothing", 100, -5000)}
    ${draft("sent", "Sent", 1000, 5000)}
    update invoices set number = 7, issue_date = '2026-12-01', due_date = '2026-12-15', from_name = 'Pike',
      to_name = 'Harbor', issued_at = '${DAY}' where id = 'sent';`);
  return db;
}

const rows = (db: Database, sql: string): Record<string, unknown>[] => {
  const [found] = db.exec(sql);
  return (found?.values ?? []).map(
    (row) => Object.fromEntries(found!.columns.map((name, i) => [name, row[i]])) as Record<string, unknown>,
  );
};

test("an update changes nothing that was there but a draft's discount that was more than its lines", async () => {
  const db = await filled();
  const tables = rows(db, "select name from sqlite_schema where type = 'table' order by 1").map(({ name }) => name);
  const all = () => new Map(tables.map((name) => [name, rows(db, `select * from "${name as string}" order by rowid`)]));
  const before = all();
  db.exec(targetsAndAgreed);
  const after = all();
  for (const [name, kept] of before) {
    if (name === "invoices") continue;
    const now = after.get(name)!;
    expect(now, String(name)).toHaveLength(kept.length);
    kept.forEach((row, i) => expect(now[i], String(name)).toMatchObject(row));
  }
  const discounts = (found: Map<unknown, Record<string, unknown>[]>) =>
    Object.fromEntries(found.get("invoices")!.map((row) => [String(row.id), row.discount_cents]));
  expect(discounts(before)).toEqual({ large: 12000, whole: 5000, small: 100, below: 100, sent: 1000 });
  expect(discounts(after)).toEqual({ large: 9000, whole: 5000, small: 100, below: 0, sent: 1000 });
  const others = (found: typeof before) => found.get("invoices")!.map(({ discount_cents: _, ...row }) => row);
  expect(others(after)).toMatchObject(others(before));
  expect(rows(db, "select day from days_off")).toEqual([{ day: "2026-11-30" }]);
  expect(rows(db, "pragma foreign_key_check")).toEqual([]);
});

test("an estimate from before is worth what it was, and its yes was to all of it", async () => {
  const db = await filled();
  db.exec(targetsAndAgreed);
  const totals = rows(
    db,
    "select e.number, t.total_cents, t.total_to_cents, t.agreed_total_cents from estimate_totals t join estimates e on e.id = t.estimate_id order by 1",
  );
  expect(totals.map((row) => Object.values(row))).toEqual([
    [101, 28333, 28333, null],
    [102, 28333, 28333, null],
    [103, 28333, 28333, 28333],
    [104, 28333, 28333, 28333],
    [105, 28333, 28333, 28333],
  ]);
});

test("a fixed amount beside hours that may be on an invoice by hand isn't offered again", async () => {
  const db = await filled();
  db.exec(targetsAndAgreed);
  expect(rows(db, "select line_id from agreed_to_bill")).toEqual([]);
  // In a price they were never billed by hand, so they aren't lost when the price goes.
  db.exec("update projects set fixed_cents = null, billable = 1 where id = 'priced'");
  expect(rows(db, "select line_id from agreed_to_bill")).toEqual([{ line_id: "f105" }]);
});
