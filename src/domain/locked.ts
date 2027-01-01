const BILLED = "This time is billed, so it can't change. Cancel its invoice first, or undo its import.";

/** Why some time can't change, in words, or null when all of it can. */
export function lockedBecause({ all, billed }: { all: number; billed: number }): string | null {
  if (!billed) return null;
  if (all === 1) return BILLED;
  const [are, them] = billed === 1 ? ["is", "it"] : ["are", "them"];
  return `Nothing was changed. Of these ${all}, ${billed} ${are} billed already. Leave ${them} out and try again.`;
}

/** Why one piece of time can't change, for the pages that show it. */
export const whyLocked = ({ billed }: { billed: boolean }): string | null =>
  lockedBecause({ all: 1, billed: Number(billed) });
