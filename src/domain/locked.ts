const ON_INVOICE = "This time is on an invoice, so it can't change. Take it off the draft, or void the invoice, first.";

/** Why some time can't change, in words, or null when all of it can. */
export function lockedBecause({ all, billed }: { all: number; billed: number }): string | null {
  if (!billed) return null;
  if (all === 1) return ON_INVOICE;
  const [are, them] = billed === 1 ? ["is", "it"] : ["are", "them"];
  return `Nothing was changed. Of these ${all}, ${billed} ${are} on an invoice. Leave ${them} out and try again.`;
}

/** Why one piece of time can't change, for the pages that show it. */
export const whyLocked = ({ billed }: { billed: boolean }): string | null =>
  lockedBecause({ all: 1, billed: Number(billed) });
