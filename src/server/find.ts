import "server-only";
import { and, asc, desc, eq, ilike, isNotNull, or, type AnyColumn } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clients, contacts, estimates, invoices, projects, tasks, timeEntries } from "@/db/schema";
import { formatDate } from "@/domain/time";
import type { Member } from "./member";

export type Found = { key: string; title: string; detail: string; href: string };

const MOST = 5;

/**
 * Whatever has these words in its name, a few of each kind. The database leaves out what the person
 * can't see, so a member never finds an invoice.
 */
export async function find(tx: Db, member: Member, text: string): Promise<Found[]> {
  const words = text.trim();
  if (words.length < 2) return [];
  const like = `%${words.replace(/[\\%_]/g, "\\$&")}%`;
  const says = (...columns: AnyColumn[]) => or(...columns.map((column) => ilike(column, like)));
  const kinds = [findClients, findProjects, findTasks, findTime];
  if (member.canManage) kinds.splice(2, 0, findContacts, findInvoices, findEstimates);
  const found: Found[] = [];
  for (const kind of kinds) found.push(...(await kind(tx, member.workspaceId, says)));
  return found;
}

type Says = (...columns: AnyColumn[]) => ReturnType<typeof or>;

async function findClients(tx: Db, ws: string, says: Says): Promise<Found[]> {
  const rows = await tx
    .select({ id: clients.id, name: clients.name })
    .from(clients)
    .where(and(eq(clients.workspaceId, ws), says(clients.name)))
    .orderBy(asc(clients.name))
    .limit(MOST);
  return rows.map(({ id, name }) => ({ key: id, title: name, detail: "Client", href: `/clients/${id}` }));
}

async function findProjects(tx: Db, ws: string, says: Says): Promise<Found[]> {
  const rows = await tx
    .select({ id: projects.id, name: projects.name, code: projects.code, client: clients.name })
    .from(projects)
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(and(eq(projects.workspaceId, ws), says(projects.name, projects.code, clients.name)))
    .orderBy(desc(projects.createdAt), asc(projects.name))
    .limit(MOST);
  return rows.map(({ id, name, code, client }) => ({
    key: id,
    title: name,
    detail: code ? `${client}, ${code}` : client,
    href: `/projects/${id}`,
  }));
}

async function findContacts(tx: Db, ws: string, says: Says): Promise<Found[]> {
  const rows = await tx
    .select({ id: contacts.id, name: contacts.name, clientId: clients.id, client: clients.name })
    .from(contacts)
    .innerJoin(clients, eq(clients.id, contacts.clientId))
    .where(and(eq(contacts.workspaceId, ws), says(contacts.name, contacts.email)))
    .orderBy(asc(contacts.name))
    .limit(MOST);
  return rows.map(({ id, name, clientId, client }) => ({
    key: id,
    title: name,
    detail: client,
    href: `/clients/${clientId}`,
  }));
}

async function findInvoices(tx: Db, ws: string, says: Says): Promise<Found[]> {
  const rows = await tx
    .select({ id: invoices.id, number: invoices.number, client: clients.name })
    .from(invoices)
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .where(and(eq(invoices.workspaceId, ws), says(invoices.number)))
    .orderBy(desc(invoices.sentAt))
    .limit(MOST);
  return rows.map(({ id, number, client }) => ({
    key: id,
    title: number ?? "",
    detail: client,
    href: `/money/${id}`,
  }));
}

async function findEstimates(tx: Db, ws: string, says: Says): Promise<Found[]> {
  const rows = await tx
    .select({ id: estimates.id, title: estimates.title, client: clients.name })
    .from(estimates)
    .innerJoin(clients, eq(clients.id, estimates.clientId))
    .where(and(eq(estimates.workspaceId, ws), says(estimates.title)))
    .orderBy(desc(estimates.createdAt))
    .limit(MOST);
  return rows.map(({ id, title, client }) => ({
    key: id,
    title,
    detail: `Estimate for ${client}`,
    href: `/money/estimates/${id}`,
  }));
}

async function findTasks(tx: Db, ws: string, says: Says): Promise<Found[]> {
  const rows = await tx
    .select({ id: tasks.id, name: tasks.name, projectId: projects.id, project: projects.name })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(eq(tasks.workspaceId, ws), says(tasks.name)))
    .orderBy(asc(tasks.name))
    .limit(MOST);
  return rows.map(({ id, name, projectId, project }) => ({
    key: id,
    title: name,
    detail: `Task in ${project}`,
    href: `/projects/${projectId}`,
  }));
}

async function findTime(tx: Db, ws: string, says: Says): Promise<Found[]> {
  const rows = await tx
    .select({ id: timeEntries.id, note: timeEntries.note, day: timeEntries.workDate, client: clients.name })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(and(eq(timeEntries.workspaceId, ws), isNotNull(timeEntries.minutes), says(timeEntries.note)))
    .orderBy(desc(timeEntries.workDate), desc(timeEntries.startedAt))
    .limit(MOST);
  return rows.map(({ id, note, day, client }) => ({
    key: id,
    title: note,
    detail: `${client}, ${formatDate(day)}`,
    href: `/time/log?find=${encodeURIComponent(note.slice(0, 80).toWellFormed())}`,
  }));
}
