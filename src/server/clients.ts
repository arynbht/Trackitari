import "server-only";
import { and, asc, count, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clients, invoiceTotals, projects } from "@/db/schema";
import { Refusal } from "./action";
import type { Member } from "./member";
import { unbilledByClient } from "./unbilled";
import { priceUnpriced } from "./rates";

type ClientColor = "sun" | "coral" | "sky" | "mint" | "lilac" | "sand";

export type ClientSummary = {
  id: string;
  name: string;
  color: string;
  unbilledCents: number;
  balanceCents: number;
  overdue: boolean;
  projectCount: number;
  archived: boolean;
};

/** Every client, by name. Each total is added up on its own, so none multiplies another. */
export async function listClients(tx: Db, member: Member): Promise<ClientSummary[]> {
  const rows = await tx
    .select({ id: clients.id, name: clients.name, color: clients.color, archivedAt: clients.archivedAt })
    .from(clients)
    .where(eq(clients.workspaceId, member.workspaceId))
    .orderBy(asc(clients.name));
  const waiting = member.canManage ? await unbilledByClient(tx, member.workspaceId) : [];
  const unbilled = new Map(waiting.map((row) => [row.clientId, row.cents]));
  const open = await openBalances(tx, member.workspaceId);
  const counts = await openProjectCounts(tx, member.workspaceId);
  return rows.map(({ archivedAt, ...client }) => ({
    ...client,
    unbilledCents: unbilled.get(client.id) ?? 0,
    balanceCents: open.get(client.id)?.balanceCents ?? 0,
    overdue: open.get(client.id)?.overdue ?? false,
    projectCount: counts.get(client.id) ?? 0,
    archived: archivedAt !== null,
  }));
}

/** What each client still owes on invoices that were sent and not voided. One paid too much doesn't settle another. */
async function openBalances(tx: Db, workspaceId: string) {
  const rows = await tx
    .select({
      clientId: invoiceTotals.clientId,
      balanceCents: sql<number>`sum(greatest(${invoiceTotals.balanceCents}, 0))`.mapWith(Number),
      overdue: sql<boolean>`bool_or(${invoiceTotals.status} = 'overdue')`,
    })
    .from(invoiceTotals)
    .where(
      and(eq(invoiceTotals.workspaceId, workspaceId), isNotNull(invoiceTotals.sentAt), isNull(invoiceTotals.voidedAt)),
    )
    .groupBy(invoiceTotals.clientId);
  return new Map(rows.map((row) => [row.clientId, row]));
}

async function openProjectCounts(tx: Db, workspaceId: string) {
  const rows = await tx
    .select({ clientId: projects.clientId, projects: count() })
    .from(projects)
    .where(and(eq(projects.workspaceId, workspaceId), isNull(projects.archivedAt)))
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
  /** Null uses the workspace's rate. */
  rateCents: number | null;
  /** Null uses the workspace's payment days. */
  paymentTermsDays: number | null;
  /** Null follows the workspace, and one minute is never rounded. Left as it is when not given. */
  roundMinutes?: number | null;
  noteRequired?: boolean;
  /** Only read for a new client. Empty means "General". */
  firstProject: string;
};

export async function saveClient(tx: Db, member: Member, input: ClientInput): Promise<string> {
  if (!member.canManage) throw new Refusal("Only an owner or a manager can add or change a client.");
  await refuseSameName(tx, member, input);
  const { id, firstProject, ...details } = input;
  if (id) return changeClient(tx, member, id, details);
  return addClient(tx, member, details, firstProject || "General");
}

async function refuseSameName(tx: Db, member: Member, { id, name }: ClientInput) {
  const [other] = await tx
    .select({ name: clients.name })
    .from(clients)
    .where(
      and(
        eq(clients.workspaceId, member.workspaceId),
        sql`lower(${clients.name}) = lower(${name})`,
        id ? ne(clients.id, id) : undefined,
      ),
    )
    .limit(1);
  if (other) throw new Refusal(`You already have a client called ${other.name}.`);
}

type Details = Omit<ClientInput, "id" | "firstProject">;

async function changeClient(tx: Db, member: Member, id: string, details: Details): Promise<string> {
  const [before] = await tx.select({ rateCents: clients.rateCents }).from(clients).where(eq(clients.id, id));
  const changed = await tx
    .update(clients)
    .set(details)
    .where(and(eq(clients.id, id), eq(clients.workspaceId, member.workspaceId)))
    .returning({ id: clients.id });
  if (!changed.length) throw new Refusal("That client can't be changed. Reload the page.");
  await priceUnpriced(tx, member.workspaceId, before?.rateCents, details.rateCents);
  return id;
}

/** A client starts with one project, so time can be logged at once. */
async function addClient(tx: Db, member: Member, details: Details, projectName: string): Promise<string> {
  const [client] = await tx
    .insert(clients)
    .values({ workspaceId: member.workspaceId, ...details })
    .returning({ id: clients.id });
  if (!client) throw new Error("The client was not saved");
  await tx.insert(projects).values({ workspaceId: member.workspaceId, clientId: client.id, name: projectName });
  return client.id;
}
