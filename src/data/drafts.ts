import { and, asc, eq, isNotNull, isNull, lt, max, ne, notInArray, sql } from "drizzle-orm";
import { hourlyAmount } from "@/domain/money";
import { agreedLines } from "./agreed-lines";
import type { Tx } from "./db";
import { keepingDiscount, refuseTooLargeDiscount } from "./draft-discount";
import { bringTax, taxAs, type Estimated } from "./draft-tax";
import { depositToTakeOff } from "./deposits";
import type { Me } from "./me";
import { Refusal } from "./refusal";
import {
  business,
  clients,
  estimates,
  expenseLines,
  expenses,
  invoiceLines,
  invoices,
  projects,
  repeatsToBill,
  timeEntries,
} from "./schema";
import { canBill, canBillExpense } from "./unbilled";

export type PriceToBill = {
  clientId: string;
  clientName: string;
  projectId: string;
  projectName: string;
  cents: number;
};

export type NewLine = Omit<typeof invoiceLines.$inferInsert, "id" | "invoiceId" | "position">;

/** The client's one draft, with a line added for everything to bill that isn't on it yet, except fixed prices. */
export async function draftInvoice(
  tx: Tx,
  me: Me,
  clientId: string,
  { emptyIsFine = false }: { emptyIsFine?: boolean } = {},
): Promise<string> {
  const client = await billedClient(tx, clientId);
  const work = [
    ...(await hourLines(tx, clientId)),
    ...(await agreedLines(tx, clientId)),
    ...(await spentLines(tx, clientId)),
    ...(await canceledRepeats(tx, clientId)),
  ];
  const open = await openDraft(tx, clientId);
  if (!emptyIsFine && !work.length && !(open && (await hasLines(tx, open.id)))) {
    throw new Refusal(`There is nothing to bill ${client.name} for yet.`);
  }
  if (open && !work.length) return open.id;
  const id = await draftInMyMoney(tx, me, client);
  await addLines(tx, id, work);
  return id;
}

/** Fixed prices that are on no invoice, unless it was canceled. */
export async function pricesToBill(tx: Tx, clientId?: string): Promise<PriceToBill[]> {
  return tx
    .select({
      clientId: clients.id,
      clientName: clients.name,
      projectId: projects.id,
      projectName: projects.name,
      cents: sql<number>`${projects.fixedCents}`,
    })
    .from(projects)
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(
      and(
        isNotNull(projects.fixedCents),
        notInArray(projects.id, onInvoices(tx, invoiceLines.priceOf)),
        clientId ? eq(projects.clientId, clientId) : undefined,
      ),
    )
    .orderBy(asc(clients.name), asc(projects.name));
}

/** Puts a project's fixed price on the client's draft, less the deposit billed for it. Returns the draft's id. */
export async function billPrice(tx: Tx, me: Me, projectId: string): Promise<string> {
  const [project] = await tx
    .select({ clientId: projects.clientId, name: projects.name, cents: projects.fixedCents })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (!project?.cents) throw new Refusal("That project has no price to bill.");
  const price = { heading: project.name, description: "Fixed price", amountCents: project.cents, priceOf: projectId };
  const deposit = await depositToTakeOff(tx, me, projectId);
  const [estimate] = await tx.select().from(estimates).where(eq(estimates.projectId, projectId));
  const draft = await draftInMyMoney(tx, me, await billedClient(tx, project.clientId));
  if (estimate) await taxAs(tx, draft, estimate);
  const invoiceId = await addToDraft(tx, me, project.clientId, [price]);
  if (deposit) {
    const depositOffLineId = await saveLine(tx, invoiceId, deposit.line);
    await tx.update(estimates).set({ depositOffLineId }).where(eq(estimates.id, deposit.estimateId));
  }
  return invoiceId;
}

/** Puts lines on the client's one draft, making it if there is none, and returns the draft's id. */
export async function addToDraft(tx: Tx, me: Me, clientId: string, lines: NewLine[]): Promise<string> {
  const id = await draftInMyMoney(tx, me, await billedClient(tx, clientId));
  await addLines(tx, id, lines);
  return id;
}

/** Prices, rates and repeating bills have no currency of their own, so they only go on a draft in the person's. */
async function draftInMyMoney(tx: Tx, me: Me, client: BilledClient): Promise<string> {
  const open = await openDraft(tx, client.id);
  if (!open) return newDraft(tx, me, client);
  if (open.currency !== me.currency) {
    throw new Refusal(
      `The draft for ${client.name} is in ${open.currency}, and you bill in ${me.currency} now. Send that draft or delete it first.`,
    );
  }
  return open.id;
}

/** The currency of each draft that isn't in the person's own, by client. Nothing is added to those. */
export async function draftsInOtherMoney(tx: Tx, me: Me): Promise<Map<string, string>> {
  const rows = await tx
    .select({ clientId: invoices.clientId, currency: invoices.currency })
    .from(invoices)
    .where(and(isNull(invoices.issuedAt), ne(invoices.currency, me.currency)));
  return new Map(rows.map(({ clientId, currency }) => [clientId, currency]));
}

/** Puts a line that bills no hours on the client's draft, such as a deposit. Less than nothing takes money off. */
export async function billWords(
  tx: Tx,
  me: Me,
  clientId: string,
  line: { description: string; amountCents: number },
  estimate: Estimated,
): Promise<{ invoiceId: string; lineId: string }> {
  const client = await billedClient(tx, clientId);
  const invoiceId = (await openDraft(tx, clientId))?.id ?? (await newDraft(tx, me, client));
  await taxAs(tx, invoiceId, estimate);
  return { invoiceId, lineId: await saveLine(tx, invoiceId, line) };
}

/** Adds a line the person wrote, or changes a line. A line billing hours only takes new words. */
export async function saveLine(
  tx: Tx,
  invoiceId: string,
  { id, description, amountCents }: { id?: string; description: string; amountCents?: number },
): Promise<string> {
  if (!id) {
    if (amountCents === undefined) throw new Refusal("Enter an amount for this line.");
    const [added] = await keepingDiscount(tx, invoiceId, () => addLines(tx, invoiceId, [{ description, amountCents }]));
    if (!added) throw new Error("The line was not saved");
    return added;
  }
  const isThisLine = and(eq(invoiceLines.id, id), eq(invoiceLines.invoiceId, invoiceId));
  const [line] = await tx.select({ minutes: invoiceLines.minutes }).from(invoiceLines).where(isThisLine);
  if (!line) throw new Refusal("That line isn't there.");
  const hourly = line.minutes !== null;
  await keepingDiscount(tx, invoiceId, () =>
    tx
      .update(invoiceLines)
      .set({ description, amountCents: hourly ? undefined : amountCents })
      .where(isThisLine),
  );
  return id;
}

export async function removeLine(tx: Tx, invoiceId: string, lineId: string): Promise<void> {
  const removed = await keepingDiscount(tx, invoiceId, () =>
    tx
      .delete(invoiceLines)
      .where(and(eq(invoiceLines.id, lineId), eq(invoiceLines.invoiceId, invoiceId)))
      .returning({ id: invoiceLines.id }),
  );
  if (!removed.length) throw new Refusal("That line isn't there.");
}

export async function updateDraft(
  tx: Tx,
  id: string,
  {
    termsDays,
    discountCents,
    taxBasisPoints,
    note,
  }: { termsDays: number; discountCents: number; taxBasisPoints: number; note: string },
): Promise<void> {
  const changed = await tx
    .update(invoices)
    .set({ termsDays, discountCents, taxBasisPoints, note })
    .where(eq(invoices.id, id))
    .returning({ id: invoices.id });
  if (!changed.length) throw new Refusal("That draft isn't there.");
  // Checked after saving, so a numbered invoice is refused by the database first.
  await refuseTooLargeDiscount(tx, id, discountCents, "The discount is more than the lines add up to.");
}

export async function deleteDraft(tx: Tx, id: string): Promise<void> {
  const deleted = await tx.delete(invoices).where(eq(invoices.id, id)).returning({ id: invoices.id });
  if (!deleted.length) throw new Refusal("That draft isn't there.");
}

type BilledClient = { id: string; name: string; termsDays: number | null };

async function billedClient(tx: Tx, clientId: string): Promise<BilledClient> {
  const [client] = await tx
    .select({ id: clients.id, name: clients.name, termsDays: clients.paymentTermsDays })
    .from(clients)
    .where(eq(clients.id, clientId));
  if (!client) throw new Refusal("That client isn't there.");
  return client;
}

async function openDraft(tx: Tx, clientId: string): Promise<{ id: string; currency: string } | undefined> {
  const [draft] = await tx
    .select({ id: invoices.id, currency: invoices.currency })
    .from(invoices)
    .where(and(eq(invoices.clientId, clientId), isNull(invoices.issuedAt)));
  return draft;
}

async function newDraft(tx: Tx, me: Me, client: BilledClient): Promise<string> {
  const [usual] = await tx.select({ termsDays: business.paymentTermsDays }).from(business);
  const termsDays = client.termsDays ?? usual?.termsDays;
  if (termsDays === undefined) throw new Error("The data file has no business row");
  const [draft] = await tx
    .insert(invoices)
    .values({ clientId: client.id, currency: me.currency, termsDays })
    .returning({ id: invoices.id });
  if (!draft) throw new Error("The draft was not saved");
  return draft.id;
}

/** What is on a draft or a numbered invoice. A canceled invoice lets go of its work. */
export const onInvoices = (
  tx: Tx,
  work:
    | typeof invoiceLines.timeEntryId
    | typeof invoiceLines.priceOf
    | typeof invoiceLines.expenseId
    | typeof invoiceLines.estimateLineId,
) =>
  tx
    .select({ id: work })
    .from(invoiceLines)
    .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
    .where(and(isNotNull(work), isNull(invoices.voidedAt)));

/** A line for every hour to bill that is on no invoice and no draft, or only those from before a day. */
export async function hourLines(tx: Tx, clientId: string, before?: string): Promise<NewLine[]> {
  const rows = await tx
    .select({
      timeEntryId: timeEntries.id,
      heading: projects.name,
      workDate: timeEntries.workDate,
      description: timeEntries.note,
      minutes: sql<number>`${timeEntries.chargeMinutes}`,
      rateCents: timeEntries.rateCents,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(
      and(
        eq(projects.clientId, clientId),
        canBill,
        before ? lt(timeEntries.workDate, before) : undefined,
        notInArray(timeEntries.id, onInvoices(tx, invoiceLines.timeEntryId)),
      ),
    )
    .orderBy(asc(projects.name), asc(timeEntries.workDate), asc(timeEntries.startedAt), asc(timeEntries.createdAt));
  return rows.map((row) => ({ ...row, amountCents: hourlyAmount(row.minutes, row.rateCents) }));
}

/** What the client pays back, in the words the database gives each one. */
async function spentLines(tx: Tx, clientId: string): Promise<NewLine[]> {
  return tx
    .select({
      expenseId: expenses.id,
      heading: expenseLines.heading,
      workDate: expenses.spentOn,
      description: expenseLines.description,
      amountCents: expenseLines.chargeCents,
    })
    .from(expenses)
    .innerJoin(expenseLines, eq(expenseLines.expenseId, expenses.id))
    .where(
      and(
        eq(expenses.clientId, clientId),
        canBillExpense,
        notInArray(expenses.id, onInvoices(tx, invoiceLines.expenseId)),
      ),
    )
    .orderBy(asc(expenses.spentOn), asc(expenses.createdAt));
}

/** What repeating bills put on invoices that were canceled, in the words and sums those had. */
export async function canceledRepeats(tx: Tx, clientId: string): Promise<NewLine[]> {
  return tx
    .select({
      repeatingRunId: repeatsToBill.runId,
      description: repeatsToBill.description,
      amountCents: repeatsToBill.amountCents,
    })
    .from(repeatsToBill)
    .where(eq(repeatsToBill.clientId, clientId))
    .orderBy(asc(repeatsToBill.dueOn), asc(repeatsToBill.position));
}

async function hasLines(tx: Tx, invoiceId: string): Promise<boolean> {
  const [line] = await tx
    .select({ id: invoiceLines.id })
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, invoiceId))
    .limit(1);
  return line !== undefined;
}

/** One at a time: a long history in one statement would pass SQLite's limit on values. */
async function addLines(tx: Tx, invoiceId: string, lines: NewLine[]): Promise<string[]> {
  const [last] = await tx
    .select({ position: max(invoiceLines.position) })
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, invoiceId));
  const before = last?.position ?? 0;
  let position = before;
  const added: string[] = [];
  for (const line of lines) {
    position += 1;
    const [row] = await tx
      .insert(invoiceLines)
      .values({ ...line, invoiceId, position })
      .returning({ id: invoiceLines.id });
    if (!row) throw new Error("The line was not saved");
    added.push(row.id);
  }
  await bringTax(tx, invoiceId, before);
  return added;
}
