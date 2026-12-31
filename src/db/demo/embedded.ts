import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { Db } from "../client";
import * as schema from "../schema";

/** Postgres inside this process, with the real migrations. For the sample workspace and tests. */
export async function embeddedDatabase(): Promise<{ db: Db; pg: PGlite }> {
  const root = process.cwd();
  const pg = await PGlite.create();
  await pg.exec(await readFile(join(root, "src/db/demo/shim.sql"), "utf8"));
  const folder = join(root, "supabase/migrations");
  for (const file of (await readdir(folder)).filter((f) => f.endsWith(".sql")).sort()) {
    await pg.exec(await readFile(join(folder, file), "utf8"));
  }
  return { db: drizzle(pg, { schema }) as unknown as Db, pg };
}
