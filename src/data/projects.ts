import { and, asc, eq, isNotNull, ne, not, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "./db";
import { clients, projects, timeEntries } from "./schema";
import { parseMoney } from "@/domain/money";
import { typedRate } from "./typed";
import { canBill, entryCents, isBilled, unbilledExpensesByProject } from "./unbilled";
import { Refusal } from "./refusal";

export type ClientDetails = {
  id: string;
  name: string;
  email: string;
  address: string;
  color: string;
  rateCents: number | null;
  paymentTermsDays: number | null;
  /** Null follows the usual rounding, and one minute is never rounded. */
  roundMinutes: number | null;
  noteRequired: boolean;
};

export type ProjectSummary = {
  id: string;
  name: string;
  /** Short, such as "HAR-2". Empty when it has none. */
  code: string;
  startsOn: string | null;
  /** Finished time, billable or not. */
  minutes: number;
  budgetMinutes: number | null;
  budgetCents: number | null;
  budgetEvery: "once" | "month";
  /** The price, when it isn't billed by the hour. */
  fixedCents: number | null;
  /** Counted as `unbilledByClient` counts it. An expense for the client as a whole is on no project. */
  unbilledCents: number;
  /** Null uses the client's rate. */
  rateCents: number | null;
  billable: boolean;
  archived: boolean;
};

/** One client, or null. `clientId` comes from the address. */
export async function clientOf(tx: Tx, clientId: string): Promise<ClientDetails | null> {
  if (!z.uuid().safeParse(clientId).success) return null;
  const [client] = await tx
    .select({
      id: clients.id,
      name: clients.name,
      email: clients.email,
      address: clients.address,
      color: clients.color,
      rateCents: clients.rateCents,
      paymentTermsDays: clients.paymentTermsDays,
      roundMinutes: clients.roundMinutes,
      noteRequired: clients.noteRequired,
    })
    .from(clients)
    .where(eq(clients.id, clientId));
  return client ?? null;
}

/** A client's projects by name, archived ones included. */
export async function projectsOf(tx: Tx, clientId: string): Promise<ProjectSummary[]> {
  const rows = await tx
    .select({
      id: projects.id,
      name: projects.name,
      code: projects.code,
      startsOn: projects.startsOn,
      budgetMinutes: projects.budgetMinutes,
      budgetCents: projects.budgetCents,
      budgetEvery: projects.budgetEvery,
      fixedCents: projects.fixedCents,
      rateCents: projects.rateCents,
      billable: projects.billable,
      archivedAt: projects.archivedAt,
    })
    .from(projects)
    .where(eq(projects.clientId, clientId))
    .orderBy(asc(projects.name));
  const time = await timeByProject(tx, clientId);
  const spent = await unbilledExpensesByProject(tx, clientId);
  return rows.map(({ archivedAt, ...project }) => ({
    ...project,
    minutes: time.get(project.id)?.minutes ?? 0,
    unbilledCents: (time.get(project.id)?.unbilledCents ?? 0) + (spent.get(project.id) ?? 0),
    archived: archivedAt !== null,
  }));
}

async function timeByProject(tx: Tx, clientId: string) {
  const rows = await tx
    .select({
      projectId: timeEntries.projectId,
      minutes: sql<number>`sum(${timeEntries.minutes})`,
      unbilledCents: sql<number>`coalesce(sum(${entryCents}) filter (where ${canBill}), 0)`,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(and(eq(projects.clientId, clientId), isNotNull(timeEntries.minutes)))
    .groupBy(timeEntries.projectId);
  return new Map(rows.map((row) => [row.projectId, row]));
}

const typedAmount = (message: string) =>
  z
    .string()
    .trim()
    .transform((text, context) => {
      if (!text) return null;
      const cents = parseMoney(text);
      if (cents) return cents;
      context.addIssue({ code: "custom", message });
      return z.NEVER;
    })
    .default(null);

/** What the project window sends: every amount and every number of hours as it was typed. */
export const projectForm = z
  .object({
    id: z.uuid().nullable(),
    clientId: z.uuid("Choose a client."),
    name: z.string().trim().min(1, "Enter the project's name.").max(160, "That name is too long."),
    code: z.string().trim().max(20, "Keep the code under 20 letters.").default(""),
    startsOn: z
      .union([z.literal(""), z.iso.date("Choose the day it starts, or leave it empty.")])
      .transform((day) => day || null)
      .default(null),
    rate: typedRate,
    budgetHours: z
      .string()
      .trim()
      .transform((text, context) => {
        if (!text) return null;
        const hours = text.replace(/,/g, "");
        const minutes = /^\d{1,6}(\.\d{1,2})?$/.test(hours) ? Math.round(Number(hours) * 60) : 0;
        if (minutes > 0) return minutes;
        context.addIssue({
          code: "custom",
          message: "Enter the budget as a number of hours, such as 40 or 12.5.",
        });
        return z.NEVER;
      }),
    budgetAmount: typedAmount("Enter the budget as an amount, such as 5000."),
    budgetEvery: z.enum(["once", "month"]).default("once"),
    price: typedAmount("Enter the price as an amount, such as 1800."),
    billable: z.boolean(),
  })
  .transform(({ rate, budgetHours, budgetAmount, price, ...input }) => ({
    ...input,
    rateCents: rate,
    budgetMinutes: budgetHours,
    budgetCents: budgetAmount,
    fixedCents: price,
  }));

type Typed = z.output<typeof projectForm>;
type Always = "id" | "clientId" | "name" | "rateCents" | "budgetMinutes" | "billable";

/** What isn't given stays as it is, or as a new project has it. */
export type ProjectInput = Pick<Typed, Always> & Partial<Omit<Typed, Always>>;

/** A price replaces the hours, so nothing on the project is billable and it has no other budget. */
const settled = <T extends Partial<ProjectInput>>(details: T): T =>
  details.fixedCents ? { ...details, billable: false, budgetMinutes: null, budgetCents: null } : details;

/** Hours follow the price: covered by it once there is one, and billed by the hour again if it goes. Billed hours stay. */
async function followPrice(tx: Tx, projectId: string, before: number | null, now: Partial<ProjectInput>) {
  const set = (covered: boolean) =>
    tx
      .update(timeEntries)
      .set({ billable: !covered, covered })
      .where(
        and(
          eq(timeEntries.projectId, projectId),
          not(isBilled),
          covered ? eq(timeEntries.billable, true) : eq(timeEntries.covered, true),
        ),
      );
  if (now.fixedCents && !before) await set(true);
  if (before && now.fixedCents === null && now.billable) await set(false);
}

/** Time already logged keeps its rate: the database sets it when the time is logged. */
export async function saveProject(tx: Tx, input: ProjectInput): Promise<string> {
  if (!(await clientOf(tx, input.clientId))) throw new Refusal("That client isn't there.");
  await refuseSameName(tx, input);
  await refuseSameCode(tx, input);
  const { id, clientId, ...typed } = input;
  const details = settled(typed);
  if (!id) {
    const [added] = await tx
      .insert(projects)
      .values({ clientId, ...details })
      .returning({ id: projects.id });
    if (!added) throw new Error("The project was not saved");
    return added.id;
  }
  const [before] = await tx.select({ fixedCents: projects.fixedCents }).from(projects).where(eq(projects.id, id));
  const changed = await tx
    .update(projects)
    .set(details)
    .where(and(eq(projects.id, id), eq(projects.clientId, clientId)))
    .returning({ id: projects.id });
  if (!changed.length) throw new Refusal("That project can't be changed.");
  await followPrice(tx, id, before?.fixedCents ?? null, details);
  return id;
}

export async function refuseSameCode(tx: Tx, { id, code }: Pick<ProjectInput, "id" | "code">) {
  if (!code) return;
  const [other] = await tx
    .select({ name: projects.name, code: projects.code })
    .from(projects)
    .where(and(sql`lower(${projects.code}) = lower(${code})`, id ? ne(projects.id, id) : undefined));
  if (other) throw new Refusal(`${other.name} already uses the code ${other.code}.`);
}

export async function refuseSameName(tx: Tx, { id, clientId, name }: Pick<ProjectInput, "id" | "clientId" | "name">) {
  const [other] = await tx
    .select({ name: projects.name })
    .from(projects)
    .where(
      and(
        eq(projects.clientId, clientId),
        sql`lower(${projects.name}) = lower(${name})`,
        id ? ne(projects.id, id) : undefined,
      ),
    )
    .limit(1);
  if (other) throw new Refusal(`This client already has a project called ${other.name}.`);
}

/** An archived project takes no new time from the picker. Its logged time stays. */
export async function setProjectArchived(tx: Tx, id: string, archived: boolean, now: Date): Promise<void> {
  const changed = await tx
    .update(projects)
    .set({ archivedAt: archived ? now : null })
    .where(eq(projects.id, id))
    .returning({ id: projects.id });
  if (!changed.length) throw new Refusal("That project can't be changed.");
}
