import initSqlJs from "sql.js";
import { expect, test } from "vitest";
import base from "../../migrations/0001_base.sql?raw";
import moneyAndTools from "../../migrations/0002_money_and_tools.sql?raw";
import creditsAndRepeats from "../../migrations/0005_credits_and_repeats.sql?raw";

test("a data file from before credits keeps its invoices, numbers and sums", async () => {
  const { Database } = await initSqlJs();
  const db = new Database();
  db.run("pragma foreign_keys = on");
  for (const sql of [base, moneyAndTools]) db.exec(sql);
  db.exec(`
    insert into clients (id, name, color, created_at) values ('c', 'Harbor', 'sun', '2026-12-01T00:00:00.000Z');
    insert into invoices (id, client_id, currency, terms_days, created_at)
      values ('i', 'c', 'USD', 14, '2026-12-01T00:00:00.000Z');
  `);
  db.exec(`
    insert into invoice_lines (id, invoice_id, position, heading, description, amount_cents)
      values ('l', 'i', 0, '', 'Work', 10000);
    update invoices set number = 7, issue_date = '2026-12-01', due_date = '2026-12-15', from_name = 'Pike',
      to_name = 'Harbor', issued_at = '2026-12-01T00:00:00.000Z' where id = 'i';
    insert into payments (id, invoice_id, amount_cents, received_on, created_at)
      values ('p', 'i', 4000, '2026-12-02', '2026-12-02T00:00:00.000Z');
  `);
  const before = db.exec("select * from invoice_totals")[0]!;
  db.exec(creditsAndRepeats);
  const after = db.exec("select * from invoice_totals")[0]!;
  expect(after.columns.slice(0, before.columns.length)).toEqual(before.columns);
  expect(after.values[0]!.slice(0, before.columns.length)).toEqual(before.values[0]);
  expect(db.exec("select number, printed_number from invoices")[0]!.values).toEqual([[7, "7"]]);
  expect(db.exec("select method from payments")[0]!.values).toEqual([["bank"]]);
});
