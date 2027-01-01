import { creditInvoice, giveBack } from "@/data/credits";
import { saveExpense, type ExpenseInput } from "@/data/expenses";
import { atBilling } from "./billing";
import { ME } from "./at-work";

const LATER = new Date("2027-12-31T12:00:00Z");

/** Someone at billing who also spends money, credits invoices and gives money back. */
export async function atSpending(agreed: Parameters<typeof atBilling>[0] = {}) {
  const work = await atBilling(agreed);
  const { run, clientId, projectId } = work;
  /** Something the client pays back, unless `over` says otherwise. */
  const spend = (day: string, amountCents: number, over: Partial<ExpenseInput> = {}) => {
    const about = { id: null, description: "Photos", category: "other" as const, clientId, projectId };
    const input = { ...about, day, billable: true, markupBasisPoints: 0, cost: { amountCents }, ...over };
    return run((tx) => saveExpense(tx, ME, input, LATER));
  };
  /** Takes some off an invoice before tax, or all that is left of it. */
  const credit = (id: string, netCents: number | null, day: string) =>
    run((tx) => creditInvoice(tx, ME, id, { netCents, reason: "Agreed" }, new Date(`${day}T15:00:00Z`)));
  const back = (id: string, amountCents: number, givenOn: string) =>
    run((tx) => giveBack(tx, ME, id, { amountCents, givenOn, method: "check", note: "" }, LATER));
  return { ...work, spend, credit, back };
}
