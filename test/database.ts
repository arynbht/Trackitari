import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { rowsOf, runAs, type Db } from "@/db/client";
import { embeddedDatabase } from "@/db/demo/embedded";
import * as t from "@/db/schema";
import type { Member } from "@/server/member";

/** Whether tests run on Supabase itself, which can take several connections at once. */
export const onSupabase = !!process.env.TEST_DATABASE_URL;

/**
 * A real Postgres with the real migrations, in memory. Make one per test file. To try the rules on
 * Supabase itself, run `supabase db reset` and set TEST_DATABASE_URL to the local database.
 */
async function connect(): Promise<{ db: Db; close: () => Promise<void> }> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    const { db, pg } = await embeddedDatabase();
    return { db, close: () => pg.close() };
  }
  const { default: postgres } = await import("postgres");
  const client = postgres(url, { prepare: false, max: 3 });
  return { db: drizzle(client, { schema: t }) as unknown as Db, close: () => client.end() };
}

export async function testDatabase() {
  const { db, close } = await connect();
  let people = 0;
  const query = async <T>(statement: SQL) => rowsOf<T>(await db.execute(statement));

  /** A signed-up person. */
  async function person(name = `Person ${++people}`): Promise<string> {
    const id = crypto.randomUUID();
    await db.execute(sql`insert into auth.users (id, email, raw_user_meta_data)
      values (${id}, ${`${id}@example.com`}, ${JSON.stringify({ name })}::jsonb)`);
    return id;
  }

  const as = <T>(userId: string, work: (tx: Db) => Promise<T>) => runAs(db, "trackitari_person", { sub: userId }, work);
  const asLink = <T>(hash: string, work: (tx: Db) => Promise<T>) =>
    runAs(db, "trackitari_link", { link_hash: hash }, work);

  /** A workspace with an owner, one client at $100 an hour and one project. */
  async function workspace(name = "Test workspace") {
    const owner = await person();
    return as(owner, async (tx) => {
      const made = await tx.execute(sql`select public.create_workspace(${name}, 'UTC') as id`);
      const { id } = first(rowsOf<{ id: string }>(made));
      const client = first(
        await tx
          .insert(t.clients)
          .values({ workspaceId: id, name: `${name} client`, rateCents: 10000 })
          .returning(),
      );
      const project = first(
        await tx.insert(t.projects).values({ workspaceId: id, clientId: client.id, name: "Project" }).returning(),
      );
      return { id, owner, clientId: client.id, projectId: project.id };
    });
  }

  async function join(workspaceId: string, role: "owner" | "manager" | "member"): Promise<string> {
    const userId = await person();
    await db.insert(t.memberships).values({ workspaceId, userId, role });
    return userId;
  }

  const asServer = <T>(work: (tx: Db) => Promise<T>) => runAs(db, "service_role", {}, work);

  return { db, query, asServer, person, as, asLink, workspace, join, close };
}

/** The owner of a test workspace, the way a page gets them. */
export const ownerOf = (ws: { id: string; owner: string }, timezone = "UTC"): Member => ({
  userId: ws.owner,
  name: "Person",
  email: "",
  role: "owner",
  canManage: true,
  workspaceId: ws.id,
  workspaceName: "",
  currency: "USD",
  timezone,
});

export function first<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error("Expected a row and got none.");
  return row;
}

/** The message Postgres gave, wherever the driver put it. */
export async function refusal(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    const cause = (error as { cause?: Error }).cause;
    return cause?.message ?? (error as Error).message;
  }
  throw new Error("Expected the database to refuse, and it didn't.");
}
