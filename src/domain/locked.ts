type Locked = { all: number; billed: number; approved: number };

const ON_INVOICE = "This time is on an invoice, so it can't change. Take it off the draft, or void the invoice, first.";
const APPROVED = "This time is approved, so it can't change. A manager can reopen the week on the Team page.";

const areWhat = (count: number, what: string) => `${count} ${count === 1 ? "is" : "are"} ${what}`;

/** Why some time can't change, in words, or null when all of it can. */
export function lockedBecause({ all, billed, approved }: Locked): string | null {
  if (!billed && !approved) return null;
  if (all === 1) return billed ? ON_INVOICE : APPROVED;
  const parts = [
    ...(billed ? [areWhat(billed, "on an invoice")] : []),
    ...(approved ? [areWhat(approved, "approved")] : []),
  ];
  const them = billed + approved === 1 ? "it" : "them";
  return `Nothing was changed. Of these ${all}, ${parts.join(" and ")}. Leave ${them} out and try again.`;
}

/** Why one piece of time can't change, for the pages that show it. */
export const whyLocked = ({ billed, approved = false }: { billed: boolean; approved?: boolean }): string | null =>
  lockedBecause({ all: 1, billed: Number(billed), approved: Number(approved) });
