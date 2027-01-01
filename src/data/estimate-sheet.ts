import { asc, desc, eq } from "drizzle-orm";
import { estimateState, type EstimateState } from "@/domain/estimate-state";
import { localDate } from "@/domain/time";
import type { Tx } from "./db";
import { billedLine, type BilledLine } from "./deposits";
import { linesOf, partiesNow, type Estimate } from "./estimates";
import type { Me } from "./me";
import { estimateAgreed, estimateLines, estimates, estimateTotals, projects } from "./schema";

export type EstimateLine = {
  id: string;
  description: string;
  /** The client may take it or leave it, so it isn't in the total. */
  optional: boolean;
  /** Null, as is the rate, for a fixed amount. */
  minutes: number | null;
  /** The high end of a range. Null when there is none. */
  toMinutes: number | null;
  rateCents: number | null;
  amountCents: number;
  toAmountCents: number | null;
};

/** What the client said yes to, with the choices they took. */
export type AgreedSum = { minutes: number; netCents: number; taxCents: number; totalCents: number };
/** What was agreed for one line. */
type AgreedLine = { lineId: string; minutes: number | null; amountCents: number };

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
  taxBasisPoints: number;
  lines: EstimateLine[];
  /** The sums are of all but the optional lines, as it was asked. `to` is the high end, or the same again. */
  totalMinutes: number;
  netCents: number;
  netToCents: number;
  taxCents: number;
  taxToCents: number;
  totalCents: number;
  totalToCents: number;
  /** Null until there is a yes. */
  agreed: (AgreedSum & { lines: AgreedLine[] }) | null;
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
    taxBasisPoints: estimate.taxBasisPoints,
    lines: lines.map(({ position: _, ...line }) => line),
    ...(await sumsOf(tx, estimate)),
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

/** The database adds them up. */
async function sumsOf(tx: Tx, { id, answer }: Estimate) {
  const [sums] = await tx.select().from(estimateTotals).where(eq(estimateTotals.estimateId, id));
  if (!sums) throw new Error("The estimate has no totals");
  const { netCents, netToCents, taxCents, taxToCents, totalCents, totalToCents } = sums;
  const asked = { netCents, netToCents, taxCents, taxToCents, totalCents, totalToCents };
  return { totalMinutes: sums.minutes, ...asked, agreed: answer === "accepted" ? await agreedOf(tx, id, sums) : null };
}

async function agreedOf(
  tx: Tx,
  id: string,
  sums: typeof estimateTotals.$inferSelect,
): Promise<EstimateSheet["agreed"]> {
  const lines = await tx
    .select({
      lineId: estimateAgreed.lineId,
      minutes: estimateAgreed.minutes,
      amountCents: estimateAgreed.amountCents,
    })
    .from(estimateAgreed)
    .innerJoin(estimateLines, eq(estimateLines.id, estimateAgreed.lineId))
    .where(eq(estimateLines.estimateId, id))
    .orderBy(asc(estimateLines.position));
  return {
    minutes: sums.agreedMinutes ?? 0,
    netCents: sums.agreedNetCents ?? 0,
    taxCents: sums.agreedTaxCents ?? 0,
    totalCents: sums.agreedTotalCents ?? 0,
    lines,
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
