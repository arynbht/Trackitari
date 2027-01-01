import { desc, eq } from "drizzle-orm";
import { estimateState, type EstimateState } from "@/domain/estimate-state";
import { localDate } from "@/domain/time";
import type { Tx } from "./db";
import { linesOf, partiesNow, type Estimate } from "./estimates";
import type { Me } from "./me";
import { estimates, invoiceLines, invoices, projects } from "./schema";

export type EstimateLine = {
  id: string;
  description: string;
  /** Null, as is the rate, for a fixed amount. */
  minutes: number | null;
  rateCents: number | null;
  amountCents: number;
};

/** A line an estimate put on an invoice. The number is null while that is a draft. */
export type BilledLine = { cents: number; invoiceId: string; number: number | null };

/** Everything on the paper, and what came of it. A draft shows the number and date it would get now. */
export type EstimateSheet = {
  id: string;
  clientId: string;
  state: EstimateState;
  number: number;
  issueDate: string;
  validUntil: string | null;
  title: string;
  currency: string;
  from: { name: string; address: string };
  to: { name: string; address: string };
  lines: EstimateLine[];
  totalMinutes: number;
  totalCents: number;
  note: string;
  emailedAt: Date | null;
  answeredAt: Date | null;
  project: { id: string; name: string } | null;
  deposit: BilledLine | null;
  depositOff: BilledLine | null;
  versionOf: { id: string; number: number | null } | null;
  replacedBy: { id: string; number: number | null } | null;
};

export async function estimateSheetOf(tx: Tx, me: Me, id: string, now: Date): Promise<EstimateSheet | null> {
  const [estimate] = await tx.select().from(estimates).where(eq(estimates.id, id));
  if (!estimate) return null;
  const copy = estimate.issuedAt ? keptCopy(estimate) : await copyNow(tx, me, estimate, now);
  const lines = await linesOf(tx, id);
  const replacedBy = await newerThan(tx, id);
  const replaced = replacedBy !== null && replacedBy.number !== null;
  return {
    id,
    clientId: estimate.clientId,
    state: estimateState({ ...estimate, replaced }, localDate(now, me.timezone)),
    number: copy.number,
    issueDate: copy.issueDate,
    validUntil: estimate.validUntil,
    title: estimate.title,
    currency: estimate.currency,
    from: { name: copy.fromName, address: copy.fromAddress },
    to: { name: copy.toName, address: copy.toAddress },
    lines: lines.map(({ position: _, ...line }) => line),
    totalMinutes: lines.reduce((sum, line) => sum + (line.minutes ?? 0), 0),
    totalCents: lines.reduce((sum, line) => sum + line.amountCents, 0),
    note: estimate.note,
    emailedAt: estimate.emailedAt,
    answeredAt: estimate.answeredAt,
    project: await projectOf(tx, estimate.projectId),
    deposit: await billedLine(tx, estimate.depositLineId),
    depositOff: await billedLine(tx, estimate.depositOffLineId),
    versionOf: await numberOf(tx, estimate.versionOf),
    replacedBy,
  };
}

async function copyNow(tx: Tx, me: Me, { clientId }: Estimate, now: Date) {
  return { ...(await partiesNow(tx, clientId)), issueDate: localDate(now, me.timezone) };
}

function keptCopy({ number, issueDate, fromName, fromAddress, toName, toAddress }: Estimate) {
  if (number === null || issueDate === null) throw new Error("A numbered estimate is missing its number or date");
  return { number, issueDate, fromName, fromAddress, toName, toAddress };
}

async function newerThan(tx: Tx, id: string) {
  const [newer] = await tx
    .select({ id: estimates.id, number: estimates.number })
    .from(estimates)
    .where(eq(estimates.versionOf, id))
    .orderBy(desc(estimates.number), desc(estimates.createdAt))
    .limit(1);
  return newer ?? null;
}

async function numberOf(tx: Tx, id: string | null) {
  if (!id) return null;
  const [found] = await tx
    .select({ id: estimates.id, number: estimates.number })
    .from(estimates)
    .where(eq(estimates.id, id));
  return found ?? null;
}

async function projectOf(tx: Tx, id: string | null) {
  if (!id) return null;
  const [found] = await tx.select({ id: projects.id, name: projects.name }).from(projects).where(eq(projects.id, id));
  return found ?? null;
}

/** Null too when its invoice was canceled: then it bills nothing, and can be billed again. */
async function billedLine(tx: Tx, lineId: string | null): Promise<BilledLine | null> {
  if (!lineId) return null;
  const [found] = await tx
    .select({
      cents: invoiceLines.amountCents,
      invoiceId: invoices.id,
      number: invoices.number,
      voidedAt: invoices.voidedAt,
    })
    .from(invoiceLines)
    .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
    .where(eq(invoiceLines.id, lineId));
  if (!found || found.voidedAt) return null;
  const { cents, invoiceId, number } = found;
  return { cents, invoiceId, number };
}
