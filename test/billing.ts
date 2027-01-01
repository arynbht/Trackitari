import type { Tx } from "@/data/db";
import { draftInvoice, saveLine, updateDraft } from "@/data/drafts";
import { addPayment, issueInvoice } from "@/data/invoices";
import { business } from "@/data/schema";
import { atWork, ME } from "./at-work";

const at = (day: string) => new Date(`${day}T15:00:00Z`);

/** Someone at work who can also send invoices on a day, and be paid. */
export async function atBilling(agreed: Parameters<typeof atWork>[0] = {}) {
  const work = await atWork(agreed);
  const { run, clientId } = work;
  await run((tx) => tx.update(business).set({ name: "Pike Software", timezone: "UTC" }));
  /** Everything there is to bill, with any lines the person adds, numbered on `day`. */
  const invoice = (
    day: string,
    more: {
      own?: [string, number][];
      discountCents?: number;
      taxBasisPoints?: number;
      then?: (tx: Tx) => unknown;
    } = {},
  ) =>
    run(async (tx) => {
      await more.then?.(tx);
      const id = await draftInvoice(tx, ME, clientId, { emptyIsFine: true });
      for (const [description, amountCents] of more.own ?? []) await saveLine(tx, id, { description, amountCents });
      const { discountCents = 0, taxBasisPoints = 0 } = more;
      await updateDraft(tx, id, { termsDays: 30, discountCents, taxBasisPoints, note: "" });
      await issueInvoice(tx, ME, id, at(day));
      return id;
    });
  const pay = (id: string, amountCents: number, receivedOn: string) =>
    run((tx) => addPayment(tx, ME, id, { amountCents, receivedOn, note: "" }, at("2027-12-31")));
  return { ...work, invoice, pay };
}
