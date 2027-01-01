import { z } from "zod";
import { deleteFile, keepFile, openFile, putReceipt, type ChosenFile } from "@/data/files";
import { messageFrom, report, type Result } from "@/data/refusal";
import { toBase64 } from "@/domain/bytes";
import { canBeShown, kindOf, MOST_BYTES, TOO_LARGE } from "@/domain/file-kind";
import { action, app, read } from "@/ui/app";

/** Reads what the person chose, before anything waits to be saved. */
export async function readChosen(file: File): Promise<Result<ChosenFile>> {
  if (file.size > MOST_BYTES) return { ok: false, error: TOO_LARGE };
  try {
    return { ok: true, data: { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } };
  } catch (error) {
    report(error);
    return { ok: false, error: `${file.name} couldn't be read. Choose it again.` };
  }
}

const chosen = z.custom<ChosenFile>();

const keep = action(
  z.object({ owner: z.object({ clientId: z.uuid(), projectId: z.uuid().optional() }), file: chosen }),
  (tx, _me, { owner, file }, now) => keepFile(tx, owner, file, now),
);

const attach = action(z.object({ expenseId: z.uuid(), file: chosen }), (tx, _me, { expenseId, file }, now) =>
  putReceipt(tx, expenseId, file, now),
);

export type FileOwner = { clientId: string; projectId?: string };

export async function addFile(owner: FileOwner, file: File): Promise<Result<string>> {
  const found = await readChosen(file);
  return found.ok ? keep({ owner, file: found.data }) : found;
}

export async function addReceipt(expenseId: string, file: File): Promise<Result<void>> {
  const found = await readChosen(file);
  return found.ok ? attach({ expenseId, file: found.data }) : found;
}

export const removeFile = action(z.uuid(), (tx, _me, id) => deleteFile(tx, id));

/** A picture to show in the window, or where a copy of anything else was saved. */
export type Opened = { picture: string; file: ChosenFile } | { savedTo: string };

/** Only a real picture is shown. A page or a program is never opened in here, whatever it is called. */
export async function openKept(id: string): Promise<Result<Opened>> {
  try {
    const file = await read((tx) => openFile(tx, id));
    const kind = kindOf(file.bytes);
    if (!canBeShown(kind)) return await saveCopy(file);
    return { ok: true, data: { picture: `data:image/${kind};base64,${toBase64(file.bytes)}`, file } };
  } catch (error) {
    report(error);
    return { ok: false, error: messageFrom(error) ?? "That file didn't open. Try again." };
  }
}

export async function saveCopy({ name, bytes }: ChosenFile): Promise<Result<{ savedTo: string }>> {
  try {
    return { ok: true, data: { savedTo: await app().saveFile(name, bytes) } };
  } catch (error) {
    report(error);
    return { ok: false, error: messageFrom(error) ?? "The file didn't save. Try again." };
  }
}
