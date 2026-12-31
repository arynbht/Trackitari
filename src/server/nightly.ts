import "server-only";
import { asService } from "@/db/client";
import { workspaces } from "@/db/schema";
import { syncCalendar } from "./calendar";
import { env } from "./env";
import { catchUp } from "./github/sync";
import { peopleOf } from "./people";

/** Everything the app does by itself, for every workspace. One that fails doesn't stop the rest. */
export async function nightly(now: Date): Promise<number> {
  const all = await asService((tx) => tx.select({ id: workspaces.id }).from(workspaces));
  let failed = 0;
  const attempt = async (what: string, workspaceId: string, work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (error) {
      failed += 1;
      console.error(`Nightly ${what} failed for workspace ${workspaceId}`, error);
    }
  };
  for (const { id } of all) {
    if (env.github) await attempt("GitHub check", id, () => catchUp(id, now));
    for (const person of await asService((tx) => peopleOf(tx, id))) {
      await attempt("calendar check", id, () => syncCalendar(person, now));
    }
  }
  return failed;
}
