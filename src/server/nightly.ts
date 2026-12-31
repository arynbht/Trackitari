import "server-only";
import { and, eq, isNull, lte } from "drizzle-orm";
import { asService, type Db } from "@/db/client";
import { automations, clients, recurringInvoices, workspaces } from "@/db/schema";
import { A_YEAR_OF, type Every } from "@/domain/repeat";
import { localDate } from "@/domain/time";
import { runAutomation } from "./act";
import { syncCalendar } from "./calendar";
import { env } from "./env";
import { catchUp } from "./github/sync";
import { peopleOf } from "./people";
import { billRepeating } from "./repeating";
import { logFailure } from "./log";

/** Everything the app does by itself, for every workspace. Returns how many jobs failed: one doesn't stop the rest. */
export async function nightly(now: Date): Promise<number> {
  const all = await asService((tx) => tx.select().from(workspaces));
  let failed = 0;
  const attempt = async (what: string, workspaceId: string, work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (error) {
      failed += 1;
      logFailure(`Nightly ${what} failed for workspace ${workspaceId}`, error);
    }
  };
  const oneWorkspace = async ({ id, timezone }: (typeof all)[number]) => {
    const people = await asService((tx) => peopleOf(tx, id));
    // Bills go first, so an automation that watches what is owed sees them.
    const today = localDate(now, timezone);
    for (const bill of await dueBills(id, today)) {
      await attempt("repeating bill", id, () => asService((tx) => billMissed(tx, bill, today)));
    }
    for (const automation of await switchedOn(id)) {
      await attempt("automation", id, () => asService((tx) => runAutomation(tx, automation, people, now)));
    }
  };
  for (const workspace of all) await attempt("run", workspace.id, () => oneWorkspace(workspace));

  // Other people's servers come last: a slow one can use up the night, and every bill has gone out by now.
  for (const { id } of all) {
    if (env.github) await attempt("GitHub check", id, () => catchUp(id, now));
    const people = await asService((tx) => peopleOf(tx, id));
    for (const person of people) await attempt("calendar check", id, () => syncCalendar(person, now));
  }
  return failed;
}

/** An archived client's bills wait until the client is brought back. */
const dueBills = (workspaceId: string, today: string) =>
  asService((tx) =>
    tx
      .select({ id: recurringInvoices.id, every: recurringInvoices.every })
      .from(recurringInvoices)
      .innerJoin(clients, eq(clients.id, recurringInvoices.clientId))
      .where(
        and(
          eq(recurringInvoices.workspaceId, workspaceId),
          isNull(recurringInvoices.pausedAt),
          isNull(clients.archivedAt),
          lte(recurringInvoices.nextOn, today),
        ),
      ),
  );

/** A night makes up for at most a year of missed bills. */
async function billMissed(tx: Db, { id, every }: { id: string; every: Every }, today: string): Promise<void> {
  for (let missed = 0; missed < A_YEAR_OF[every]; missed++) {
    if (!(await billRepeating(tx, id, today))) return;
  }
}

const switchedOn = (workspaceId: string) =>
  asService((tx) =>
    tx
      .select()
      .from(automations)
      .where(and(eq(automations.workspaceId, workspaceId), eq(automations.enabled, true))),
  );
