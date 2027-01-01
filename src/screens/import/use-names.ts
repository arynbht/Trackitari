import { useMemo, useState } from "react";
import type { ClientNames } from "@/data/import-names";
import type { ImportRow } from "@/data/imports";

const same = (text: string) => text.toLowerCase();

/** What the person picked for names they don't have yet. No entry means add it as new. */
type Picks = Record<string, string>;

const projectKey = (row: ImportRow) => JSON.stringify([same(row.client), same(row.project)]);

const uniqueBy = (rows: ImportRow[], key: (row: ImportRow) => string) => [
  ...new Map(rows.map((row) => [key(row), row])).values(),
];

export type Choice = {
  id: string;
  label: string;
  fresh: string;
  options: string[];
  value: string;
  pick: (value: string) => void;
};

/** The rows under the names the person chose, and the choices still open to them. */
export function useNames(ready: ImportRow[], clients: ClientNames[]): { rows: ImportRow[]; choices: Choice[] } {
  const [clientPicks, setClientPicks] = useState<Picks>({});
  const [projectPicks, setProjectPicks] = useState<Picks>({});
  const clientOf = (name: string) => clients.find((client) => same(client.name) === same(name));

  const withClients = useMemo(
    () => ready.map((row) => ({ ...row, client: clientPicks[same(row.client)] || row.client })),
    [ready, clientPicks],
  );
  const rows = useMemo(
    () => withClients.map((row) => ({ ...row, project: projectPicks[projectKey(row)] || row.project })),
    [withClients, projectPicks],
  );

  const clientChoices = uniqueBy(ready, (row) => same(row.client))
    .filter((row) => clients.length && !clientOf(row.client))
    .map((row) => ({
      id: `client ${same(row.client)}`,
      label: `Client “${row.client}” in your file`,
      fresh: "Add as a new client",
      options: clients.map((client) => client.name),
      value: clientPicks[same(row.client)] ?? "",
      pick: (value: string) => setClientPicks({ ...clientPicks, [same(row.client)]: value }),
    }));
  const projectChoices = uniqueBy(withClients, projectKey).flatMap((row) => {
    const client = clientOf(row.client);
    if (!client?.projects.length || client.projects.some((project) => same(project) === same(row.project))) return [];
    return {
      id: `project ${projectKey(row)}`,
      label: `Project “${row.project}” for ${client.name}`,
      fresh: "Add as a new project",
      options: client.projects,
      value: projectPicks[projectKey(row)] ?? "",
      pick: (value: string) => setProjectPicks({ ...projectPicks, [projectKey(row)]: value }),
    };
  });
  return { rows, choices: [...clientChoices, ...projectChoices] };
}
