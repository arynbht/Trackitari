import initSqlJs from "sql.js";
import base from "../../migrations/0001_base.sql?raw";
import moneyAndTools from "../../migrations/0002_money_and_tools.sql?raw";
import expensesAndFiles from "../../migrations/0003_expenses_and_files.sql?raw";
import creditsAndRepeats from "../../migrations/0004_credits_and_repeats.sql?raw";
import estimatesAndImports from "../../migrations/0005_estimates_and_imports.sql?raw";
import targetsAndAgreed from "../../migrations/0006_targets_choices_and_agreed.sql?raw";
import claudeCodeProblem from "../../migrations/0007_claude_code_problem.sql?raw";
import { storeOn, type Param, type Run, type Store } from "./db";

/** The same migrations the installed app runs, in the same order. */
const MIGRATIONS = [
  base,
  moneyAndTools,
  expensesAndFiles,
  creditsAndRepeats,
  estimatesAndImports,
  targetsAndAgreed,
  claudeCodeProblem,
];

/** A real SQLite in memory, with the real rules. The sample and every test run on it. */
export async function memoryStore(locateFile?: (file: string) => string): Promise<{ store: Store; run: Run }> {
  const { Database } = await initSqlJs(locateFile ? { locateFile } : {});
  const db = new Database();
  db.run("pragma foreign_keys = on");
  for (const sql of MIGRATIONS) db.exec(sql);
  const run: Run = async (sql, params) => {
    const query = db.prepare(
      sql,
      params.map((p) => (typeof p === "boolean" ? Number(p) : p)),
    );
    try {
      const rows: Param[][] = [];
      while (query.step()) rows.push(query.get() as Param[]);
      return rows;
    } finally {
      query.free();
    }
  };
  return { store: storeOn(run), run };
}
