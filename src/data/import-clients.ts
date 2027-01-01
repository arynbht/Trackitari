import { z } from "zod";
import type { Tx } from "./db";
import { freeColor, existingNames, sameName } from "./import-names";
import { addImport, MOST_ROWS } from "./imports";
import { Refusal } from "./refusal";
import { clients, projects } from "./schema";

export const importedClients = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(160),
      email: z.union([z.literal(""), z.email()]),
      address: z.string().max(2000),
      rateCents: z.number().int().min(0).nullable(),
    }),
  )
  .min(1, "There are no clients to bring in.")
  .max(MOST_ROWS, "A file can bring in at most 5,000 clients.");

/** Adds the clients nobody has yet, each with a project so time can be logged at once. Returns how many. */
export async function importClients(
  tx: Tx,
  { fileName, rows }: { fileName: string; rows: z.output<typeof importedClients> },
  now: Date,
): Promise<number> {
  const found = (await existingNames(tx)).clients;
  const fresh = rows.filter((row) => !found.has(sameName(row.name)));
  if (!fresh.length) throw new Refusal("You have every client in this file already.");
  const importId = await addImport(tx, "clients", fileName, fresh.length, now);
  const taken = [...found.values()].map(({ color }) => color);
  for (const row of fresh) {
    const color = freeColor(taken);
    taken.push(color);
    const [client] = await tx
      .insert(clients)
      .values({ ...row, color, importId, createdAt: now })
      .returning({ id: clients.id });
    if (!client) throw new Error("The client was not saved");
    await tx.insert(projects).values({ clientId: client.id, name: "General", importId, createdAt: now });
  }
  return fresh.length;
}
