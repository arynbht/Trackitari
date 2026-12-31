import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { clients, estimateLines, estimates } from "@/db/schema";
import { hourlyAmount } from "@/domain/money";
import { Refusal } from "./action";
import { newClientLink } from "./client-links";
import type { Member } from "./member";
import { clientOf, saveProject } from "./projects";

export type EstimateLineInput = { description: string } & (
  { minutes: number; rateCents: number } | { amountCents: number }
);

export type EstimateInput = {
  /** Null for a new estimate. */
  id: string | null;
  clientId: string;
  title: string;
  /** The last day the client can answer. Null for no last day. */
  validUntil: string | null;
  lines: EstimateLineInput[];
};

export type EstimateStatus = "draft" | "sent" | "expired" | "accepted" | "declined";

const GONE = "That estimate isn't there any more. Reload the page.";
const MOST_LINES = 50;
/** A project takes the estimate's title as its name, and a name holds no more. */
const LONGEST_TITLE = 160;

function refuseUnlessManager(member: Member) {
  if (!member.canManage) throw new Refusal("Only an owner or a manager can change an estimate.");
}

/** The estimate, held so nobody else can change it until this is done. */
async function hold(tx: Db, member: Member, id: string) {
  refuseUnlessManager(member);
  const [estimate] = await tx
    .select()
    .from(estimates)
    .where(and(eq(estimates.id, id), eq(estimates.workspaceId, member.workspaceId)))
    .for("update");
  if (!estimate) throw new Refusal(GONE);
  return estimate;
}

async function holdUnsent(tx: Db, member: Member, id: string) {
  const estimate = await hold(tx, member, id);
  if (estimate.sentAt) throw new Refusal("This estimate was already sent, so it can't be changed or deleted.");
  return estimate;
}

export async function saveEstimate(tx: Db, member: Member, input: EstimateInput): Promise<string> {
  refuseUnlessManager(member);
  const { id, lines, ...details } = { ...input, title: input.title.trim() };
  refuseBadTitle(details.title);
  if (lines.length < 1 || lines.length > MOST_LINES) {
    throw new Refusal(`An estimate has from 1 to ${MOST_LINES} lines.`);
  }
  if (!(await clientOf(tx, member, details.clientId))) throw new Refusal("That client isn't there. Reload the page.");
  const saved = id ? await changeEstimate(tx, member, id, details) : await addEstimate(tx, member, details);
  await replaceLines(tx, member, saved, lines);
  return saved;
}

function refuseBadTitle(title: string) {
  if (!title) throw new Refusal("Give the estimate a title.");
  if (title.length > LONGEST_TITLE) throw new Refusal(`Keep the title to ${LONGEST_TITLE} characters or fewer.`);
}

type Details = Omit<EstimateInput, "id" | "lines">;

async function addEstimate(tx: Db, member: Member, details: Details): Promise<string> {
  const [added] = await tx
    .insert(estimates)
    .values({ workspaceId: member.workspaceId, ...details })
    .returning({ id: estimates.id });
  if (!added) throw new Error("The estimate was not saved");
  return added.id;
}

async function changeEstimate(tx: Db, member: Member, id: string, details: Details): Promise<string> {
  await holdUnsent(tx, member, id);
  await tx.update(estimates).set(details).where(eq(estimates.id, id));
  return id;
}

async function replaceLines(tx: Db, member: Member, estimateId: string, lines: EstimateLineInput[]) {
  await tx.delete(estimateLines).where(eq(estimateLines.estimateId, estimateId));
  await tx.insert(estimateLines).values(
    lines.map((line, index) => ({
      workspaceId: member.workspaceId,
      estimateId,
      position: index + 1,
      description: line.description,
      ...priced(line),
    })),
  );
}

function priced(line: EstimateLineInput) {
  if (!("minutes" in line)) return { minutes: null, rateCents: null, amountCents: line.amountCents };
  const { minutes, rateCents } = line;
  return { minutes, rateCents, amountCents: hourlyAmount(minutes, rateCents) };
}

export async function sendEstimate(tx: Db, member: Member, id: string, now: Date): Promise<void> {
  await holdUnsent(tx, member, id);
  await tx.update(estimates).set({ sentAt: now }).where(eq(estimates.id, id));
}

/** Another link to an estimate that was sent. The ones before it keep working. */
export async function linkAgain(tx: Db, member: Member, id: string, now: Date): Promise<string> {
  const { sentAt, clientId } = await hold(tx, member, id);
  if (!sentAt) throw new Refusal("Send this estimate first. Then it has a link.");
  return newClientLink(tx, member, clientId, now);
}

export async function deleteEstimate(tx: Db, member: Member, id: string): Promise<void> {
  await holdUnsent(tx, member, id);
  await tx.delete(estimates).where(eq(estimates.id, id));
}

/** Expired by the same day the database stops taking an answer. */
const status = sql<EstimateStatus>`case
  when ${estimates.acceptedAt} is not null then 'accepted'
  when ${estimates.declinedAt} is not null then 'declined'
  when ${estimates.sentAt} is null then 'draft'
  when ${estimates.validUntil} < private.today() then 'expired'
  else 'sent'
end`;

/** Every estimate of the workspace, or the one asked for, with what its lines add up to. */
function summaries(tx: Db, member: Member, id?: string) {
  return tx
    .select({
      id: estimates.id,
      clientId: estimates.clientId,
      clientName: clients.name,
      color: clients.color,
      title: estimates.title,
      validUntil: estimates.validUntil,
      sentAt: estimates.sentAt,
      projectId: estimates.projectId,
      totalCents: sql<number>`coalesce(sum(${estimateLines.amountCents}), 0)`.mapWith(Number),
      totalMinutes: sql<number>`coalesce(sum(${estimateLines.minutes}), 0)`.mapWith(Number),
      status,
    })
    .from(estimates)
    .innerJoin(clients, eq(clients.id, estimates.clientId))
    .leftJoin(estimateLines, eq(estimateLines.estimateId, estimates.id))
    .where(and(eq(estimates.workspaceId, member.workspaceId), id ? eq(estimates.id, id) : undefined))
    .groupBy(estimates.id, clients.id)
    .orderBy(desc(estimates.createdAt), asc(estimates.title));
}

/** The newest first. */
export async function listEstimates(tx: Db, member: Member) {
  return summaries(tx, member);
}

/** One estimate with its lines, or null. `id` comes from the address bar. */
export async function estimateOf(tx: Db, member: Member, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const [estimate] = await summaries(tx, member, id);
  if (!estimate) return null;
  const lines = await tx
    .select({
      description: estimateLines.description,
      minutes: estimateLines.minutes,
      rateCents: estimateLines.rateCents,
      amountCents: estimateLines.amountCents,
    })
    .from(estimateLines)
    .where(eq(estimateLines.estimateId, id))
    .orderBy(asc(estimateLines.position));
  return { ...estimate, lines };
}

/** The project an accepted estimate became. It is made the first time this is asked. */
export async function startProject(tx: Db, member: Member, id: string): Promise<string> {
  const { acceptedAt, projectId, clientId, title } = await hold(tx, member, id);
  if (projectId) return projectId;
  if (!acceptedAt) throw new Refusal("A project starts once the client has accepted the estimate.");
  const made = await saveProject(tx, member, {
    id: null,
    clientId,
    name: title,
    ...(await agreedIn(tx, id)),
    billable: true,
  });
  await tx.update(estimates).set({ projectId: made }).where(eq(estimates.id, id));
  return made;
}

/**
 * The hours agreed, and the rate when every line has the same one. With several, the client's usual rate
 * is used. An estimate with only amounts on it agreed a fixed price.
 */
async function agreedIn(tx: Db, estimateId: string) {
  const all = await tx
    .select({
      minutes: estimateLines.minutes,
      rateCents: estimateLines.rateCents,
      amountCents: estimateLines.amountCents,
    })
    .from(estimateLines)
    .where(eq(estimateLines.estimateId, estimateId));
  const lines = all.filter((line) => line.minutes !== null);
  if (!lines.length) {
    const fixedCents = all.reduce((sum, line) => sum + line.amountCents, 0) || null;
    return { budgetMinutes: null, rateCents: null, fixedCents };
  }
  const rates = new Set(lines.map((line) => line.rateCents));
  return {
    budgetMinutes: lines.reduce((sum, line) => sum + (line.minutes ?? 0), 0) || null,
    rateCents: rates.size === 1 ? (lines[0]?.rateCents ?? null) : null,
  };
}
