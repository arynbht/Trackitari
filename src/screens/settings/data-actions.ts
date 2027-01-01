import { messageFrom, report, type Result } from "@/data/refusal";
import { loadSettings } from "@/data/settings";
import { takeOut, takeOutName } from "@/data/take-out/take-out";
import { localDate } from "@/domain/time";
import { zip } from "@/domain/zip";
import { app, changed, read } from "@/ui/app";
import { forgetLook } from "@/ui/look";
import { go } from "@/ui/route";

/** Saves the zip into Downloads, and says where it went. */
export async function saveEverything(): Promise<Result<string>> {
  try {
    const { files, name, today } = await read(async (tx, me, now) => ({
      files: await takeOut(tx, me, now),
      name: takeOutName(me, now),
      today: localDate(now, me.timezone),
    }));
    return { ok: true, data: await app().saveFile(name, zip(files, today)) };
  } catch (error) {
    const message = messageFrom(error);
    if (!message) report(error);
    return { ok: false, error: message ?? "The zip didn't save. Try again." };
  }
}

/** The second place, and whether copies from this computer can be reached there now. */
export type SecondPlace = { folder: string; copies: "some" | "none" | "unreached" };

export async function lookForCopies(): Promise<SecondPlace | null> {
  const folder = (await read(loadSettings)).secondFolder;
  if (!folder) return null;
  try {
    return { folder, copies: (await app().secondCopyAt()) === null ? "none" : "some" };
  } catch {
    return { folder, copies: "unreached" };
  }
}

/** Says what couldn't be removed once the data was gone, or null when all of it is. */
export async function eraseEverything(secondPlaceToo: boolean): Promise<Result<string | null>> {
  try {
    const left = await app().erase(secondPlaceToo);
    forgetLook();
    return { ok: true, data: left };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Every page reads the empty data, which has the first page come up. */
export function startAgain(): void {
  go("/today");
  changed();
}
