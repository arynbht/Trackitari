import { drizzle, type SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";
import * as schema from "./schema";

export type Param = string | number | boolean | null;

/** Runs one statement on the data file, whichever one is open: the app's, or one in memory for the sample. */
export type Run = (sql: string, params: Param[]) => Promise<Param[][]>;

/** What every query is given. It is always inside a transaction. */
export type Tx = Omit<SqliteRemoteDatabase<typeof schema>, "transaction" | "batch">;

export interface Store {
  /** Reads. Several can't see different moments of the same data. */
  read: <T>(work: (tx: Tx) => Promise<T>) => Promise<T>;
  /** Saves all of what `work` does, or none of it. */
  write: <T>(work: (tx: Tx) => Promise<T>) => Promise<T>;
}

/** There is one connection, so each piece of work waits for the one before it to finish. */
export function storeOn(run: Run): Store {
  const tx: Tx = drizzle(
    async (sql, params, method) => {
      const rows = await run(sql, params as Param[]);
      // For `get`, one row is asked for, and none is said by leaving it out.
      return { rows: method === "get" ? (rows[0] as unknown as Param[][]) : rows };
    },
    { schema },
  );
  let last: Promise<unknown> = Promise.resolve();
  const inTurn =
    (begin: string) =>
    <T>(work: (tx: Tx) => Promise<T>): Promise<T> => {
      const mine = last.then(async () => {
        await run(begin, []);
        try {
          const done = await work(tx);
          await run("commit", []);
          return done;
        } catch (error) {
          await run("rollback", []).catch(() => undefined);
          throw error;
        }
      });
      last = mine.catch(() => undefined);
      return mine;
    };
  return { read: inTurn("begin"), write: inTurn("begin immediate") };
}
