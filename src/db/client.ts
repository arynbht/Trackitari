import "server-only";
import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { demoDb } from "./demo/db";
import { env } from "@/server/env";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** The rows of a raw query. The two drivers wrap them differently. */
export function rowsOf<T>(result: unknown): T[] {
  return Array.isArray(result) ? (result as T[]) : (result as { rows: T[] }).rows;
}

const globals = globalThis as typeof globalThis & { trackitariDb?: Promise<Db> };

async function connect(): Promise<Db> {
  if (env.demo) return demoDb();
  const [{ default: postgres }, { drizzle }] = await Promise.all([
    import("postgres"),
    import("drizzle-orm/postgres-js"),
  ]);
  // The pooler hands a connection to someone else after every transaction, so nothing may be
  // remembered between them: no prepared statements, and every setting below is local.
  return drizzle(postgres(env.databaseUrl, { prepare: false, max: 5 }), { schema }) as unknown as Db;
}

const db = () => (globals.trackitariDb ??= connect());

/** Puts the sample workspace back as it was. Refuses anywhere else. */
export function restartDemo(): void {
  if (!env.demo) throw new Error("Only the sample workspace can start over.");
  delete globals.trackitariDb;
}

type Role = "trackitari_person" | "trackitari_link" | "service_role";

/** Runs `work` in one transaction, as one role, so the database applies that role's rules. */
export async function runAs<T>(
  on: Db,
  role: Role,
  claims: Record<string, string>,
  work: (tx: Db) => Promise<T>,
): Promise<T> {
  return on.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('request.jwt.claims', ${JSON.stringify({ ...claims, role })}, true),
                 set_config('role', ${role}, true)`,
    );
    return work(tx as unknown as Db);
  });
}

/** As the signed-in person. This is the one to use: they can only reach what is theirs. */
export async function asUser<T>(userId: string, work: (tx: Db) => Promise<T>): Promise<T> {
  return runAs(await db(), "trackitari_person", { sub: userId }, work);
}

/**
 * As someone who opened a client link: that client's sent invoices and estimates only.
 * @public
 */
export async function asClientLink<T>(linkHash: string, work: (tx: Db) => Promise<T>): Promise<T> {
  return runAs(await db(), "trackitari_link", { link_hash: linkHash }, work);
}

/**
 * Past every rule. Only for work nobody is signed in for: the nightly job, and a webhook whose
 * signature was checked. Filter by workspace yourself.
 * @public
 */
export async function asService<T>(work: (tx: Db) => Promise<T>): Promise<T> {
  return runAs(await db(), "service_role", {}, work);
}
