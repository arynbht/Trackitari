import { and, asc, desc, eq, isNotNull, or, sql, type AnyColumn } from "drizzle-orm";
import type { Tx } from "./db";
import { clients, contacts, projects, tasks, timeEntries } from "./schema";
import { REPORT_PAGES } from "@/domain/report-pages";
import { formatDate } from "@/domain/time";

export type Found = { key: string; title: string; detail: string; href: string };

const MOST = 5;

/** Whatever has these words in its name, a few of each kind. */
export async function find(tx: Tx, text: string): Promise<Found[]> {
  const words = text.trim();
  if (words.length < 2) return [];
  const says = (...columns: AnyColumn[]) => or(...columns.map((column) => has(column, words)));
  const kinds = [findClients, findProjects, findContacts, findTasks, findTime];
  const found: Found[] = [];
  for (const kind of kinds) found.push(...(await kind(tx, says)));
  return [...found, ...findReports(words)];
}

/** Reports have no place in the bar, so they are found by how any word about them starts. */
function findReports(typed: string): Found[] {
  const wanted = typed.toLowerCase().split(/\s+/);
  return REPORT_PAGES.filter(({ label, about }) => {
    const said = `reports ${label} ${about}`.toLowerCase().split(/[\s,]+/);
    return wanted.every((word) => said.some((one) => one.startsWith(word)));
  })
    .slice(0, MOST)
    .map(({ href, label, about }) => ({ key: href, title: label, detail: `Report: ${about}`, href }));
}

/** Whether a column has these words in it, whatever capitals either was typed with. */
export const has = (column: AnyColumn, words: string) =>
  sql`${column} like ${`%${words.replace(/[\\%_]/g, "\\$&")}%`} escape '\\'`;

type Says = (...columns: AnyColumn[]) => ReturnType<typeof or>;

async function findClients(tx: Tx, says: Says): Promise<Found[]> {
  const rows = await tx
    .select({ id: clients.id, name: clients.name })
    .from(clients)
    .where(says(clients.name))
    .orderBy(asc(clients.name))
    .limit(MOST);
  return rows.map(({ id, name }) => ({ key: id, title: name, detail: "Client", href: `/clients/${id}` }));
}

async function findProjects(tx: Tx, says: Says): Promise<Found[]> {
  const rows = await tx
    .select({ id: projects.id, name: projects.name, code: projects.code, client: clients.name })
    .from(projects)
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(says(projects.name, projects.code, clients.name))
    .orderBy(desc(projects.createdAt), asc(projects.name))
    .limit(MOST);
  return rows.map(({ id, name, code, client }) => ({
    key: id,
    title: name,
    detail: code ? `${client}, ${code}` : client,
    href: `/projects/${id}`,
  }));
}

async function findContacts(tx: Tx, says: Says): Promise<Found[]> {
  const rows = await tx
    .select({ id: contacts.id, name: contacts.name, clientId: clients.id, client: clients.name })
    .from(contacts)
    .innerJoin(clients, eq(clients.id, contacts.clientId))
    .where(says(contacts.name, contacts.email))
    .orderBy(asc(contacts.name))
    .limit(MOST);
  return rows.map(({ id, name, clientId, client }) => ({
    key: id,
    title: name,
    detail: client,
    href: `/clients/${clientId}`,
  }));
}

async function findTasks(tx: Tx, says: Says): Promise<Found[]> {
  const rows = await tx
    .select({ id: tasks.id, name: tasks.name, projectId: projects.id, project: projects.name })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(says(tasks.name))
    .orderBy(asc(tasks.name))
    .limit(MOST);
  return rows.map(({ id, name, projectId, project }) => ({
    key: id,
    title: name,
    detail: `Task in ${project}`,
    href: `/projects/${projectId}`,
  }));
}

async function findTime(tx: Tx, says: Says): Promise<Found[]> {
  const rows = await tx
    .select({ id: timeEntries.id, note: timeEntries.note, day: timeEntries.workDate, client: clients.name })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(and(isNotNull(timeEntries.minutes), says(timeEntries.note)))
    .orderBy(desc(timeEntries.workDate), desc(timeEntries.startedAt))
    .limit(MOST);
  return rows.map(({ id, note, day, client }) => ({
    key: id,
    title: note,
    detail: `${client}, ${formatDate(day)}`,
    href: `/time/log?find=${encodeURIComponent(note.slice(0, 80).toWellFormed())}`,
  }));
}
