import { and, asc, desc, eq, isNotNull, isNull, or } from "drizzle-orm";
import { estimateState, type EstimateState } from "@/domain/estimate-state";
import { hourlyAmount } from "@/domain/money";
import { localDate } from "@/domain/time";
import type { Tx } from "./db";
import type { Me } from "./me";
import { Refusal } from "./refusal";
import { business, clients, estimateAgreed, estimateLines, estimates, estimateTotals } from "./schema";
import { loadSettings } from "./settings";

/** `to` is the high end of a range. Without one the line is what it is. */
export type EstimateLineInput = { description: string; optional?: boolean } & (
  | { minutes: number; toMinutes?: number | null; rateCents: number }
  | { amountCents: number; toAmountCents?: number | null }
);

export type EstimateInput = {
  /** Null for a new estimate. */
  id: string | null;
  clientId: string;
  title: string;
  /** The last day it holds. Null for no last day. */
  validUntil: string | null;
  note: string;
  taxBasisPoints?: number;
  lines: EstimateLineInput[];
};

export type Estimate = typeof estimates.$inferSelect;

const MOST_LINES = 50;

export async function theEstimate(tx: Tx, id: string): Promise<Estimate> {
  const [estimate] = await tx.select().from(estimates).where(eq(estimates.id, id));
  if (!estimate) throw new Refusal("That estimate isn't there.");
  return estimate;
}

/** The database refuses a change to one that has its number. */
export async function saveEstimate(tx: Tx, me: Me, input: EstimateInput, now: Date): Promise<string> {
  const { id, lines, ...details } = input;
  if (!lines.length) throw new Refusal("Add at least one line.");
  if (lines.length > MOST_LINES) throw new Refusal(`An estimate can have ${MOST_LINES} lines at most.`);
  const [client] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, details.clientId));
  if (!client) throw new Refusal("That client isn't there.");
  const saved = id ? await changeEstimate(tx, id, details) : await addEstimate(tx, me, details, now);
  await tx.delete(estimateLines).where(eq(estimateLines.estimateId, saved));
  await tx
    .insert(estimateLines)
    .values(lines.map((line, position) => ({ estimateId: saved, position, ...priced(line) })));
  return saved;
}

type Details = Omit<EstimateInput, "id" | "lines">;

async function addEstimate(tx: Tx, me: Me, details: Details, now: Date): Promise<string> {
  const [added] = await tx
    .insert(estimates)
    .values({ ...details, currency: me.currency, createdAt: now })
    .returning({ id: estimates.id });
  if (!added) throw new Error("The estimate was not saved");
  return added.id;
}

async function changeEstimate(tx: Tx, id: string, details: Details): Promise<string> {
  const changed = await tx.update(estimates).set(details).where(eq(estimates.id, id)).returning({ id: estimates.id });
  if (!changed.length) throw new Refusal("That estimate isn't there.");
  return id;
}

function priced(line: EstimateLineInput) {
  const { description, optional = false } = line;
  if (!("minutes" in line)) {
    const { amountCents, toAmountCents = null } = line;
    return { description, optional, minutes: null, toMinutes: null, rateCents: null, amountCents, toAmountCents };
  }
  const { minutes, toMinutes = null, rateCents } = line;
  const toAmountCents = toMinutes === null ? null : hourlyAmount(toMinutes, rateCents);
  const amountCents = hourlyAmount(minutes, rateCents);
  return { description, optional, minutes, toMinutes, rateCents, amountCents, toAmountCents };
}

export async function deleteEstimate(tx: Tx, id: string): Promise<void> {
  const deleted = await tx.delete(estimates).where(eq(estimates.id, id)).returning({ id: estimates.id });
  if (!deleted.length) throw new Refusal("That estimate isn't there.");
}

/** What is printed of both sides, copied onto an estimate when it gets its number. */
export async function partiesNow(tx: Tx, clientId: string) {
  const mine = await loadSettings(tx);
  const [client] = await tx.select().from(clients).where(eq(clients.id, clientId));
  if (!client) throw new Error("The estimate has no client");
  return {
    number: mine.nextEstimate,
    fromName: mine.name.trim() || mine.person.trim(),
    fromAddress: mine.address,
    toName: client.name,
    toAddress: client.address,
  };
}

/** Gives a draft its number and its own copy of what is printed. One that has them keeps them. */
export async function issueEstimate(tx: Tx, me: Me, id: string, now: Date): Promise<number> {
  const estimate = await theEstimate(tx, id);
  if (estimate.number !== null) return estimate.number;
  const issueDate = localDate(now, me.timezone);
  if (estimate.validUntil && estimate.validUntil < issueDate) {
    throw new Refusal("The day it holds until has passed. Choose a later one or leave it empty.");
  }
  const copy = await partiesNow(tx, estimate.clientId);
  if (!copy.fromName) throw new Refusal("Say who the estimate is from in Settings first.");
  await tx
    .update(estimates)
    .set({ ...copy, issueDate, issuedAt: now })
    .where(eq(estimates.id, id));
  await tx.update(business).set({ nextEstimate: copy.number + 1 });
  return copy.number;
}

export async function noteEstimateEmailed(tx: Tx, id: string, now: Date): Promise<void> {
  await theEstimate(tx, id);
  await tx.update(estimates).set({ emailedAt: now }).where(eq(estimates.id, id));
}

/**
 * What was agreed on a yes, by line: the minutes of hours, or the cents of a fixed amount. An optional line that
 * isn't here was left, and any other that isn't is at its low end.
 */
export type Agreed = Record<string, number>;

/** What the client said. Null takes back an answer written down by mistake, while nothing has come of it. */
export async function answerEstimate(
  tx: Tx,
  id: string,
  answer: Estimate["answer"],
  now: Date,
  agreed: Agreed = {},
): Promise<void> {
  const { issuedAt, answer: before, projectId, depositLineId } = await theEstimate(tx, id);
  if (!issuedAt) throw new Refusal("Save its PDF first, so that it has a number to say yes to.");
  if (before === "accepted" && (projectId || depositLineId)) {
    throw new Refusal("This estimate has a project or a deposit already, so the yes stays.");
  }
  // The database only lets what was agreed change while there is no yes.
  if (answer === "accepted") {
    await tx.update(estimates).set({ answer: null, answeredAt: null }).where(eq(estimates.id, id));
    await writeAgreed(tx, id, agreed);
  }
  await tx
    .update(estimates)
    .set({ answer, answeredAt: answer && now })
    .where(eq(estimates.id, id));
}

async function writeAgreed(tx: Tx, id: string, agreed: Agreed): Promise<void> {
  const counted = (await linesOf(tx, id)).filter((line) => !line.optional || agreed[line.id] !== undefined);
  for (const { id: lineId, minutes, rateCents, amountCents } of counted) {
    const said = agreed[lineId] ?? minutes ?? amountCents;
    const on =
      minutes === null
        ? { minutes, amountCents: said }
        : { minutes: said, amountCents: hourlyAmount(said, rateCents ?? 0) };
    await tx.insert(estimateAgreed).values({ lineId, ...on });
  }
}

/** A draft with the same lines, to change and send in its place. Asked again, it is the same draft. */
export async function newVersion(tx: Tx, me: Me, id: string, now: Date): Promise<string> {
  const { issuedAt, clientId, title, validUntil, note, taxBasisPoints } = await theEstimate(tx, id);
  if (!issuedAt) throw new Refusal("This estimate is still a draft, so change it here.");
  const [open] = await tx
    .select({ id: estimates.id })
    .from(estimates)
    .where(and(eq(estimates.versionOf, id), isNull(estimates.issuedAt)));
  if (open) return open.id;
  const stillHolds = validUntil && validUntil >= localDate(now, me.timezone) ? validUntil : null;
  const made = await addEstimate(tx, me, { clientId, title, validUntil: stillHolds, note, taxBasisPoints }, now);
  await tx.update(estimates).set({ versionOf: id }).where(eq(estimates.id, made));
  const lines = await linesOf(tx, id);
  await tx.insert(estimateLines).values(lines.map(({ id: _old, ...line }) => ({ ...line, estimateId: made })));
  return made;
}

export const linesOf = (tx: Tx, estimateId: string) =>
  tx
    .select({
      id: estimateLines.id,
      position: estimateLines.position,
      description: estimateLines.description,
      optional: estimateLines.optional,
      minutes: estimateLines.minutes,
      toMinutes: estimateLines.toMinutes,
      rateCents: estimateLines.rateCents,
      amountCents: estimateLines.amountCents,
      toAmountCents: estimateLines.toAmountCents,
    })
    .from(estimateLines)
    .where(eq(estimateLines.estimateId, estimateId))
    .orderBy(asc(estimateLines.position));

export type EstimateRow = {
  id: string;
  /** Null for a draft. */
  number: number | null;
  client: { id: string; name: string; color: string };
  title: string;
  validUntil: string | null;
  issueDate: string | null;
  currency: string;
  /** What was agreed once there is a yes, and before that the low end of what was asked. */
  totalCents: number;
  /** The high end, or the same again when there is no range left. */
  totalToCents: number;
  state: EstimateState;
  started: boolean;
};

/** Every estimate, the newest first. */
export async function listEstimates(tx: Tx, today: string): Promise<EstimateRow[]> {
  const rows = await tx
    .select({
      estimate: estimates,
      client: { id: clients.id, name: clients.name, color: clients.color },
      asked: { from: estimateTotals.totalCents, to: estimateTotals.totalToCents },
      agreedCents: estimateTotals.agreedTotalCents,
    })
    .from(estimates)
    .innerJoin(clients, eq(clients.id, estimates.clientId))
    .innerJoin(estimateTotals, eq(estimateTotals.estimateId, estimates.id))
    .orderBy(desc(estimates.createdAt), desc(estimates.number));
  const replaced = new Set(
    (
      await tx
        .select({ old: estimates.versionOf })
        .from(estimates)
        .where(and(isNotNull(estimates.versionOf), isNotNull(estimates.issuedAt)))
    ).map((row) => row.old),
  );
  return rows.map(({ estimate, client, asked, agreedCents }) => ({
    id: estimate.id,
    number: estimate.number,
    client,
    title: estimate.title,
    validUntil: estimate.validUntil,
    issueDate: estimate.issueDate,
    currency: estimate.currency,
    totalCents: agreedCents ?? asked.from,
    totalToCents: agreedCents ?? asked.to,
    state: estimateState({ ...estimate, replaced: replaced.has(estimate.id) }, today),
    started: estimate.projectId !== null,
  }));
}

/** Who an estimate can be for. One that is for an archived client keeps them. */
export const clientsToEstimate = (tx: Tx, keep: string | null) =>
  tx
    .select({ id: clients.id, name: clients.name, email: clients.email, rateCents: clients.rateCents })
    .from(clients)
    .where(or(isNull(clients.archivedAt), eq(clients.id, keep ?? "")))
    .orderBy(asc(clients.name));
