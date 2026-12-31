import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import { memoryStore } from "@/data/memory";
import { messageFrom } from "@/data/refusal";
import { clients, projects, timeEntries } from "@/data/schema";

export const ME: Me = { timezone: "UTC", currency: "USD" };

export function only<T>(rows: T[]): T {
  const [row] = rows;
  if (!row || rows.length > 1) throw new Error(`Expected one row, and there were ${rows.length}.`);
  return row;
}

/** One client at $100 an hour with one project, "Project", and ways to log time and read it back. */
export async function atWork(agreed: Partial<typeof projects.$inferInsert> = {}) {
  const { store } = await memoryStore();
  const run = <T>(work: (tx: Tx) => Promise<T>) => store.write(work);
  const { clientId, projectId } = await run(async (tx) => {
    const client = only(await tx.insert(clients).values({ name: "Harbor", rateCents: 10_000 }).returning());
    const project = only(
      await tx
        .insert(projects)
        .values({ clientId: client.id, name: "Project", ...agreed })
        .returning(),
    );
    return { clientId: client.id, projectId: project.id };
  });
  const log = (hours: number, more: Partial<typeof timeEntries.$inferInsert> = {}) =>
    run(async (tx) =>
      only(
        await tx
          .insert(timeEntries)
          .values({ projectId, workDate: "2026-12-09", minutes: hours * 60, ...more })
          .returning(),
      ),
    );
  return { run, clientId, projectId, log };
}

/** What someone is told when `work` is refused. */
export async function toldWhy(work: Promise<unknown>): Promise<string | null> {
  try {
    await work;
  } catch (error) {
    return messageFrom(error);
  }
  throw new Error("Expected a refusal, and it saved.");
}
