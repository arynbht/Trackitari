import { z } from "zod";
import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import type { Result } from "@/data/refusal";
import { loadSettings, saveSettings } from "@/data/settings";
import { timerFromAnotherDay } from "@/data/time";
import { logChoices, logTotals } from "@/data/time-log";
import { readView } from "@/domain/log-view";
import { localDate } from "@/domain/time";
import { action, app, changed } from "@/ui/app";

export type Counts = { entries: number; clients: number };

export type Facts = { timezone: string; today: string; secondFolder: string; here: Counts };

/** What the page needs from the data file. */
export async function loadFacts(tx: Tx, me: Me, now: Date): Promise<Facts> {
  const today = localDate(now, me.timezone);
  const { secondFolder } = await loadSettings(tx);
  return { timezone: me.timezone, today, secondFolder, here: await countHere(tx, today) };
}

/** Counted as a copy counts them: every client, and every entry with the running timer. */
async function countHere(tx: Tx, today: string): Promise<Counts> {
  const finished = (await logTotals(tx, readView({ days: "all" }, today))).counts.all;
  // No day is "", so this is the running timer whatever its day.
  const running = await timerFromAnotherDay(tx, "");
  return { entries: finished + (running ? 1 : 0), clients: (await logChoices(tx)).clients.length };
}

const saveSecondFolder = action(z.string(), (tx, _me, secondFolder) => saveSettings(tx, { secondFolder }));

/** What to tell the person afterwards, or null when what they see says it already. */
type Said = Result<string | null>;

/** Rust answers with a sentence, as a string. */
async function ask(work: () => Promise<unknown>, said: string | null, lead = ""): Promise<Said> {
  try {
    await work();
    return { ok: true, data: said };
  } catch (error) {
    return { ok: false, error: lead + (error instanceof Error ? error.message : String(error)) };
  }
}

export async function chooseSecondFolder(): Promise<Said> {
  let folder: string | undefined;
  const chosen = await ask(async () => {
    [folder] = await app().chooseFolders("Choose a folder for your copies", false);
  }, null);
  if (!chosen.ok || folder === undefined) return chosen;
  const saved = await saveSecondFolder(folder);
  if (!saved.ok) return saved;
  return ask(
    () => app().backupNow(),
    `A copy is now in the Trackitari folder inside ${folder}.`,
    `No copy reached ${folder} yet. `,
  );
}

export async function stopSecondFolder(): Promise<Said> {
  const saved = await saveSecondFolder("");
  return saved.ok ? { ok: true, data: null } : saved;
}

export const makeCopy = (): Promise<Said> => ask(() => app().backupNow(), "A new copy is made.");

export const openCopies = (): Promise<Said> => ask(() => app().openBackups(), null);

export async function goBackTo(name: string, when: string): Promise<Said> {
  const restored = await ask(() => app().restore(name), `You went back to the copy from ${when}.`);
  if (restored.ok) changed();
  return restored;
}
