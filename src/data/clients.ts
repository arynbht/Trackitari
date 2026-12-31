import { and, asc, count, eq, isNull, ne, sql } from "drizzle-orm";
import type { Tx } from "./db";
import { clients, projects } from "./schema";
import { Refusal } from "./refusal";
import { unbilledByClient } from "./unbilled";

type ClientColor = "sun" | "coral" | "sky" | "mint" | "lilac" | "sand";

export type ClientSummary = {
  id: string;
  name: string;
  color: string;
  unbilledCents: number;
  projectCount: number;
  archived: boolean;
};

/** Every client, by name. */
export async function listClients(tx: Tx): Promise<ClientSummary[]> {
  const rows = await tx
    .select({ id: clients.id, name: clients.name, color: clients.color, archivedAt: clients.archivedAt })
    .from(clients)
    .orderBy(asc(clients.name));
  const waiting = await unbilledByClient(tx);
  const unbilled = new Map(waiting.map((row) => [row.clientId, row.cents]));
  const counts = await openProjectCounts(tx);
  return rows.map(({ archivedAt, ...client }) => ({
    ...client,
    unbilledCents: unbilled.get(client.id) ?? 0,
    projectCount: counts.get(client.id) ?? 0,
    archived: archivedAt !== null,
  }));
}

async function openProjectCounts(tx: Tx) {
  const rows = await tx
    .select({ clientId: projects.clientId, projects: count() })
    .from(projects)
    .where(isNull(projects.archivedAt))
    .groupBy(projects.clientId);
  return new Map(rows.map((row) => [row.clientId, row.projects]));
}

export type ClientInput = {
  /** Null for a new client. */
  id: string | null;
  name: string;
  email: string;
  address: string;
  color: ClientColor;
  /** Null uses the usual rate. */
  rateCents: number | null;
  /** Null uses the usual payment days. */
  paymentTermsDays: number | null;
  /** Null follows the usual rounding, and one minute is never rounded. Left as it is when not given. */
  roundMinutes?: number | null;
  noteRequired?: boolean;
  /** Only read for a new client. Empty means "General". */
  firstProject: string;
};

export async function saveClient(tx: Tx, input: ClientInput): Promise<string> {
  await refuseSameName(tx, input);
  const { id, firstProject, ...details } = input;
  if (id) return changeClient(tx, id, details);
  return addClient(tx, details, firstProject || "General");
}

async function refuseSameName(tx: Tx, { id, name }: ClientInput) {
  const [other] = await tx
    .select({ name: clients.name })
    .from(clients)
    .where(and(sql`lower(${clients.name}) = lower(${name})`, id ? ne(clients.id, id) : undefined))
    .limit(1);
  if (other) throw new Refusal(`You already have a client called ${other.name}.`);
}

type Details = Omit<ClientInput, "id" | "firstProject">;

async function changeClient(tx: Tx, id: string, details: Details): Promise<string> {
  const changed = await tx.update(clients).set(details).where(eq(clients.id, id)).returning({ id: clients.id });
  if (!changed.length) throw new Refusal("That client can't be changed.");
  return id;
}

/** A client starts with one project, so time can be logged at once. */
async function addClient(tx: Tx, details: Details, projectName: string): Promise<string> {
  const [client] = await tx.insert(clients).values(details).returning({ id: clients.id });
  if (!client) throw new Error("The client was not saved");
  await tx.insert(projects).values({ clientId: client.id, name: projectName });
  return client.id;
}
