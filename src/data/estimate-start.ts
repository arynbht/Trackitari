/** What a client's yes starts: a project, a deposit, and taking the deposit off the last bill. */
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "./db";
import { billedLine, lineTakingOff, refuseOtherMoney } from "./deposits";
import { billWords, onInvoices } from "./drafts";
import { estimateSheetOf, type EstimateSheet } from "./estimate-sheet";
import type { Me } from "./me";
import { saveProject } from "./projects";
import { Refusal } from "./refusal";
import { estimates, invoiceLines, invoices, projects } from "./schema";

/** `price` bills what was agreed. `hours` bills the time it takes, with the hours agreed as the budget. */
export type Bills = "price" | "hours";

/** The project an accepted estimate was for. It is made once. */
export async function startProject(
  tx: Tx,
  me: Me,
  id: string,
  { name, bills }: { name: string; bills: Bills },
  now: Date,
): Promise<string> {
  const sheet = await accepted(tx, me, id, now);
  if (sheet.project) return sheet.project.id;
  await refuseOtherVersion(tx, id);
  refuseOtherMoney(me, sheet);
  const agreed = { id: null, clientId: sheet.clientId, name };
  const made = await saveProject(
    tx,
    bills === "price"
      ? { ...agreed, billable: false, rateCents: null, budgetMinutes: null, fixedCents: sheet.agreed.netCents }
      : { ...agreed, billable: true, rateCents: oneRate(sheet), budgetMinutes: sheet.agreed.minutes || null },
  );
  await tx.update(estimates).set({ projectId: made }).where(eq(estimates.id, id));
  return made;
}

/** The rate when every hour has the same one. With several, the client's own rate is used. */
function oneRate({ lines, agreed }: Accepted): number | null {
  const hours = new Set(agreed.lines.filter((line) => line.minutes !== null).map((line) => line.lineId));
  const rates = new Set(lines.filter((line) => hours.has(line.id)).map((line) => line.rateCents));
  return rates.size === 1 ? ([...rates][0] ?? null) : null;
}

/** Puts a deposit, before tax, on the client's draft, and returns the draft's id. */
export async function billDeposit(tx: Tx, me: Me, id: string, cents: number, now: Date): Promise<string> {
  const sheet = await accepted(tx, me, id, now);
  if (sheet.deposit) throw new Refusal("Its deposit is on an invoice already.");
  await refuseOtherVersion(tx, id);
  if (sheet.project && (await isPriceBilled(tx, sheet.project.id))) {
    throw new Refusal("The whole price is on an invoice already, so there is no deposit to ask for.");
  }
  if (cents > sheet.agreed.netCents) throw new Refusal("The deposit is more than the whole estimate.");
  if (cents === sheet.agreed.netCents) {
    throw new Refusal("That is the whole estimate, not a deposit. Make its project and bill the price instead.");
  }
  const description = `Deposit for ${sheet.title}, estimate ${sheet.number}`;
  const { invoiceId, lineId } = await billWords(tx, me, sheet.clientId, { description, amountCents: cents }, sheet);
  await refuseOtherCurrency(tx, invoiceId, sheet);
  await tx.update(estimates).set({ depositLineId: lineId }).where(eq(estimates.id, id));
  return invoiceId;
}

/** Takes the deposit off the client's draft, so that it isn't charged twice. Returns the draft's id. */
export async function takeDepositOff(tx: Tx, me: Me, id: string, now: Date): Promise<string> {
  const sheet = await accepted(tx, me, id, now);
  if (!sheet.deposit) throw new Refusal("No deposit was billed for this estimate.");
  if (sheet.depositOff) throw new Refusal("The deposit is taken off an invoice already.");
  const { invoiceId, lineId } = await billWords(tx, me, sheet.clientId, lineTakingOff(sheet.deposit), sheet);
  await refuseOtherCurrency(tx, invoiceId, sheet);
  await tx.update(estimates).set({ depositOffLineId: lineId }).where(eq(estimates.id, id));
  return invoiceId;
}

type Accepted = EstimateSheet & { agreed: NonNullable<EstimateSheet["agreed"]> };

/** Versions of one estimate are for the same work, so only one of them starts it. */
async function refuseOtherVersion(tx: Tx, id: string): Promise<void> {
  const versions = sql`with recursive version(id) as (
    select ${id} union select e.id from version v join estimates o on o.id = v.id
    join estimates e on e.version_of = o.id or e.id = o.version_of
  ) select id from version where id <> ${id}`;
  const others = await tx
    .select()
    .from(estimates)
    .where(sql`${estimates.id} in (${versions})`);
  for (const { number, projectId, depositLineId } of others) {
    const other = `Estimate ${number} is another version of this one and has`;
    if (projectId) {
      throw new Refusal(`${other} its project already. Change the price or the budget of that project instead.`);
    }
    if (await billedLine(tx, depositLineId)) throw new Refusal(`${other} a deposit already. Go on from that one.`);
  }
}

async function isPriceBilled(tx: Tx, projectId: string): Promise<boolean> {
  const billed = onInvoices(tx, invoiceLines.priceOf);
  return (await tx.$count(projects, and(eq(projects.id, projectId), inArray(projects.id, billed)))) > 0;
}

async function accepted(tx: Tx, me: Me, id: string, now: Date): Promise<Accepted> {
  const sheet = await estimateSheetOf(tx, me, id, now);
  if (!sheet) throw new Refusal("That estimate isn't there.");
  const { agreed } = sheet;
  if (!agreed) throw new Refusal("Mark the estimate accepted first.");
  return { ...sheet, agreed };
}

async function refuseOtherCurrency(tx: Tx, invoiceId: string, { currency }: EstimateSheet) {
  const [draft] = await tx.select({ currency: invoices.currency }).from(invoices).where(eq(invoices.id, invoiceId));
  if (draft && draft.currency !== currency) {
    throw new Refusal(`The estimate is in ${currency} and the draft invoice is in ${draft.currency}.`);
  }
}
