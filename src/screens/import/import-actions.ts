import { z } from "zod";
import type { Tx } from "@/data/db";
import { importClients, importedClients } from "@/data/import-clients";
import { clientNames } from "@/data/import-names";
import { importHours, importRows, listImports, previewImport, undoImport, type ImportRow } from "@/data/imports";
import type { Me } from "@/data/me";
import { formatDate, localDate } from "@/domain/time";
import { action } from "@/ui/app";

export async function loadImports(tx: Tx, me: Me) {
  const past = await listImports(tx);
  return {
    clients: await clientNames(tx),
    currency: me.currency,
    past: past.map(({ createdAt, ...file }) => ({
      ...file,
      on: formatDate(localDate(createdAt, me.timezone), "full"),
    })),
  };
}

export type PastFile = Awaited<ReturnType<typeof loadImports>>["past"][number];

/** What would come of these rows. They come back with it, so an old answer isn't taken for a new one. */
export const previewOf = (rows: ImportRow[]) => async (tx: Tx) => ({
  rows,
  preview: rows.length ? await previewImport(tx, rows) : null,
});

const fileName = z.string().trim().min(1);

export const bringInHours = action(
  z.object({ fileName, rows: importRows, allBilled: z.boolean() }),
  (tx, me, file, now) => importHours(tx, me, file, now),
);

export const bringInClients = action(z.object({ fileName, rows: importedClients }), (tx, _me, file, now) =>
  importClients(tx, file, now),
);

export const undoFile = action(z.string(), (tx, _me, id, now) => undoImport(tx, id, now));
