import { asc } from "drizzle-orm";
import type { Tx } from "./db";
import { clients, projects } from "./schema";

const COLORS = ["sun", "coral", "sky", "mint", "lilac", "sand"] as const;

type Names = { client: string; project: string };
type FoundProject = { id: string; clientId: string; name: string; billable: boolean };

/** Every client and project, found by name whatever its case. */
export type Existing = {
  clients: Map<string, { id: string; name: string; color: string }>;
  projects: Map<string, FoundProject>;
};

export const sameName = (text: string) => text.toLowerCase();

const projectKey = (clientId: string, project: string) => `${clientId}/${sameName(project)}`;

const PROJECT = { id: projects.id, clientId: projects.clientId, name: projects.name, billable: projects.billable };

export async function existingNames(tx: Tx): Promise<Existing> {
  const clientRows = await tx
    .select({ id: clients.id, name: clients.name, color: clients.color })
    .from(clients)
    .orderBy(asc(clients.name));
  const projectRows = await tx.select(PROJECT).from(projects).orderBy(asc(projects.name));
  return {
    clients: new Map(clientRows.map((client) => [sameName(client.name), client])),
    projects: new Map(projectRows.map((project) => [projectKey(project.clientId, project.name), project])),
  };
}

export function findProject({ clients, projects }: Existing, names: Names): FoundProject | undefined {
  const client = clients.get(sameName(names.client));
  return client && projects.get(projectKey(client.id, names.project));
}

export type ClientNames = { name: string; projects: string[] };

/** Each client with the names of their projects, to match a file's names to. */
export async function clientNames(tx: Tx): Promise<ClientNames[]> {
  const found = await existingNames(tx);
  const all = [...found.projects.values()];
  return [...found.clients.values()].map(({ id, name }) => ({
    name,
    projects: all.filter((project) => project.clientId === id).map((project) => project.name),
  }));
}

/** The colour fewest clients have, so a new one can be told apart from those there already. */
export function freeColor(taken: string[]) {
  const count = (color: string) => taken.filter((one) => one === color).length;
  return COLORS.reduce((best, color) => (count(color) < count(best) ? color : best));
}

/** Adds the clients and projects the rows name and nobody has yet. Returns how to find a row's project. */
export async function addMissingNames(tx: Tx, rows: Names[], importId: string, now: Date) {
  const found = await existingNames(tx);
  const added = { importId, createdAt: now };
  for (const row of rows) {
    if (!found.clients.has(sameName(row.client))) {
      const [client] = await tx
        .insert(clients)
        .values({ name: row.client, color: freeColor([...found.clients.values()].map(({ color }) => color)), ...added })
        .returning({ id: clients.id, name: clients.name, color: clients.color });
      found.clients.set(sameName(row.client), client!);
    }
    if (!findProject(found, row)) {
      const clientId = found.clients.get(sameName(row.client))!.id;
      const [project] = await tx
        .insert(projects)
        .values({ clientId, name: row.project, ...added })
        .returning(PROJECT);
      found.projects.set(projectKey(clientId, row.project), project!);
    }
  }
  return (row: Names) => findProject(found, row)!;
}
