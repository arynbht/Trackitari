import { meOf } from "@/data/me";
import { billWhatIsDue } from "@/data/repeating";
import type { Native } from "@/native/native";

/** Puts the repeating bills that have come due on their drafts. True when there was something to put there. */
export const billNow = (native: Native): Promise<boolean> =>
  native.store.write(async (tx) => (await billWhatIsDue(tx, await meOf(tx), native.now())) > 0);
