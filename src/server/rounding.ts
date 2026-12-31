import "server-only";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clients, workspaces } from "@/db/schema";

/** The step a client's time is rounded up to, or null when it isn't. */
export type StepFor = (clientId: string | undefined) => number | null;

/** For time that isn't logged yet. Once it is, the database has worked out what to charge. */
export async function roundingOf(tx: Db, workspaceId: string): Promise<StepFor> {
  const [workspace] = await tx
    .select({ step: workspaces.roundMinutes })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  const rows = await tx
    .select({ id: clients.id, step: clients.roundMinutes })
    .from(clients)
    .where(eq(clients.workspaceId, workspaceId));
  const own = new Map(rows.map((row) => [row.id, row.step]));
  return (clientId) => own.get(clientId ?? "") ?? workspace?.step ?? null;
}
