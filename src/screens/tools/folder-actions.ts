import { z } from "zod";
import { listClients, type ClientSummary } from "@/data/clients";
import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import type { Result } from "@/data/refusal";
import { loadSettings } from "@/data/settings";
import { openProjects } from "@/data/time";
import { addFolder, assignFolder, removeFolder, toolsList, type FolderFor, type FolderRow } from "@/data/tools";
import { action, app, changed, read } from "@/ui/app";
import { fillDay } from "@/work/fill-day";
import { readMeetings } from "@/work/read-calendar";
import { report } from "@/data/refusal";

export const NOT_FOR_A_CLIENT = "none";
export const STOP_READING = "stop";

/** The client being typed on the first page. They have no row yet, so the page keeps which folders are theirs. */
export type ComingClient = { name: string; folderIds: string[]; onChange: (folderIds: string[]) => void };
export const COMING = "coming";

export type Choice = { value: string; label: string };

/** What the tools page needs from the data file. */
export async function loadTools(tx: Tx, me: Me, now: Date) {
  const clients = await listClients(tx);
  const { claudeCode } = await loadSettings(tx);
  return {
    ...(await toolsList(tx, me, now)),
    timezone: me.timezone,
    claudeCode,
    clients,
    choices: await clientChoices(tx, clients),
  };
}

/** Each client who can be given a folder, by project when they have more than one. */
async function clientChoices(tx: Tx, clients: ClientSummary[]): Promise<Choice[]> {
  const open = await openProjects(tx);
  return clients
    .filter((client) => !client.archived)
    .flatMap(({ id, name }) => {
      const own = open.filter((project) => project.clientId === id).sort((a, b) => a.name.localeCompare(b.name));
      if (!own.length) return [{ value: `client:${id}`, label: name }];
      return own.map((project) => ({
        value: `project:${project.id}`,
        label: own.length > 1 ? `${name}, ${project.name}` : name,
      }));
    });
}

/** The choice a folder has now, or "" when nobody has said who it is for. */
export function choiceOf({ projectId, notForAClient }: FolderRow): string {
  if (notForAClient) return NOT_FOR_A_CLIENT;
  return projectId ? `project:${projectId}` : "";
}

function folderFor(choice: string): FolderFor {
  if (choice === NOT_FOR_A_CLIENT) return NOT_FOR_A_CLIENT;
  const [kind, id = ""] = choice.split(":");
  return kind === "project" ? { projectId: id } : { clientId: id };
}

export const chooseFor = action(z.object({ id: z.string(), choice: z.string() }), (tx, me, { id, choice }, now) =>
  choice === STOP_READING ? removeFolder(tx, me, id, now) : assignFolder(tx, me, id, folderFor(choice), now),
);

const saveFolders = action(z.array(z.object({ path: z.string(), name: z.string() })), async (tx, _me, found) => {
  const ids: string[] = [];
  for (const folder of found) ids.push(await addFolder(tx, folder));
  return ids;
});

export async function addFolders(): Promise<Result<null>> {
  let found;
  try {
    const paths = await app().chooseFolders("Choose your project folders", true);
    found = await Promise.all(paths.map((path) => app().lookAtFolder(path)));
  } catch (error) {
    // Rust answers with a sentence, as a string.
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  if (!found.length) return { ok: true, data: null };
  const saved = await saveFolders(found);
  if (!saved.ok) return saved;
  // Not waited for: the folders are on the page already, and reading them can take a while.
  void readNow(saved.data).catch(report);
  return { ok: true, data: null };
}

async function readNow(added: string[]): Promise<void> {
  await fillAndShow();
  // A run that was already going when they were added didn't have them.
  const missed = await read(async (tx, me, now) => {
    const { folders } = await toolsList(tx, me, now);
    return folders.some(({ id, readAt, problem }) => added.includes(id) && !readAt && !problem);
  });
  if (missed) await fillAndShow();
}

/** Shows what came of it even when nothing new was kept: a folder may have a problem to say. */
async function fillAndShow(): Promise<void> {
  await fillDay(app(), readMeetings);
  changed();
}
