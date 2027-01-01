import { z } from "zod";
import type { Result } from "@/data/refusal";
import { noteReminded, type ToRemind } from "@/data/reminders";
import { saveSettings } from "@/data/settings";
import { REMINDERS, reminderEmail } from "@/domain/reminder";
import { action } from "@/ui/app";
import { openEmail } from "./pdf-file";

const noteWritten = action(z.object({ id: z.string(), kind: z.enum(REMINDERS) }), (tx, _me, { id, kind }, now) =>
  noteReminded(tx, id, kind, now),
);

/** Opens the next reminder in the person's own mail app, then remembers that it was written. */
export async function writeReminder(invoice: ToRemind, today: string): Promise<Result<void>> {
  const { id, next, email, clientName } = invoice;
  const opened = await openEmail(reminderEmail(invoice, next.kind, email, today), email || clientName);
  return opened.ok ? noteWritten({ id, kind: next.kind }) : opened;
}

/** A working day on which they didn't work. */
export const wasOff = action(z.iso.date(), (tx, _me, dayOff) => saveSettings(tx, { dayOff }));
