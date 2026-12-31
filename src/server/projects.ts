import "server-only";
import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { billedPrices, billedTime, clients, invoices, projects, repos, timeEntries } from "@/db/schema";
import { parseMoney } from "@/domain/money";
import { Refusal } from "./action";
import { now } from "./clock";
import type { Member } from "./member";
import { isApproved } from "./unbilled";
import { priceUnpriced, typedRate } from "./rates";

export type ClientDetails = {
  id: string;
  name: string;
  email: string;
  address: string;
  color: string;
  rateCents: number | null;
  paymentTermsDays: number | null;
  /** Null follows the workspace, and one minute is never rounded. */
  roundMinutes: number | null;
  noteRequired: boolean;
};

export type ProjectSummary = {
  id: string;
  name: string;
  /** Short, such as "HAR-2". Empty when it has none. */
  code: string;
  startsOn: string | null;
  /** Finished time, billable or not. A member's counts only their own. */
  minutes: number;
  budgetMinutes: number | null;
  /** This and `fixedCents` are null for a member. */
  budgetCents: number | null;
  budgetEvery: "once" | "month";
  /** The price, when it isn't billed by the hour. */
  fixedCents: number | null;
  /** Null for a member, who can't see what has been invoiced. */
  unbilledCents: number | null;
  /** Null uses the client's rate. */
  rateCents: number | null;
  billable: boolean;
  repos: string[];
  archived: boolean;
};

/** One client of this workspace, or null. `clientId` comes from the address bar. */
export async function clientOf(tx: Db, member: Member, clientId: string): Promise<ClientDetails | null> {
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
    .where(and(eq(clients.id, clientId), eq(clients.workspaceId, member.workspaceId)));
  if (!client) return null;
  return member.canManage ? client : { ...client, email: "", address: "", rateCents: null };
}

/** A client's projects by name, archived ones included. */
export async function projectsOf(tx: Db, member: Member, clientId: string): Promise<ProjectSummary[]> {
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
    .where(and(eq(projects.workspaceId, member.workspaceId), eq(projects.clientId, clientId)))
    .orderBy(asc(projects.name));
  const time = await timeByProject(tx, member.workspaceId, clientId);
  const linked = await reposByProject(tx, member.workspaceId, clientId);
  return rows.map(({ archivedAt, ...project }) => ({
    ...project,
    minutes: time.get(project.id)?.minutes ?? 0,
    rateCents: member.canManage ? project.rateCents : null,
    budgetCents: member.canManage ? project.budgetCents : null,
    fixedCents: member.canManage ? project.fixedCents : null,
    unbilledCents: member.canManage ? (time.get(project.id)?.unbilledCents ?? 0) : null,
    repos: linked.get(project.id) ?? [],
    archived: archivedAt !== null,
  }));
}

/** Unbilled is counted as `unbilledByClient` counts it, so a client's projects add up to its total. */
async function timeByProject(tx: Db, workspaceId: string, clientId: string) {
  const rows = await tx
    .select({
      projectId: timeEntries.projectId,
      minutes: sql<number>`sum(${timeEntries.minutes})`.mapWith(Number),
      unbilledCents: sql<number>`coalesce(
        sum(round(${timeEntries.chargeMinutes}::numeric * ${timeEntries.rateCents} / 60))
          filter (where ${timeEntries.billable} and ${billedTime.timeEntryId} is null and ${isApproved}),
        0
      )`.mapWith(Number),
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .where(
      and(
        eq(timeEntries.workspaceId, workspaceId),
        eq(projects.clientId, clientId),
        sql`${timeEntries.minutes} is not null`,
      ),
    )
    .groupBy(timeEntries.projectId);
  return new Map(rows.map((row) => [row.projectId, row]));
}

async function reposByProject(tx: Db, workspaceId: string, clientId: string) {
  const rows = await tx
    .select({ projectId: repos.projectId, fullName: repos.fullName })
    .from(repos)
    .innerJoin(projects, eq(projects.id, repos.projectId))
    .where(and(eq(repos.workspaceId, workspaceId), eq(projects.clientId, clientId)))
    .orderBy(asc(repos.fullName));
  const byProject = new Map<string, string[]>();
  for (const { projectId, fullName } of rows) {
    byProject.set(projectId, [...(byProject.get(projectId) ?? []), fullName]);
  }
  return byProject;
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
    priceCoversLogged: z.boolean().default(false),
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

function refuseUnlessManager(member: Member) {
  if (!member.canManage) throw new Refusal("Only an owner or a manager can change a project.");
}

/** A price replaces the hours, so nothing on the project is billable and it has no other budget. */
const settled = <T extends Partial<ProjectInput>>(details: T): T =>
  details.fixedCents ? { ...details, billable: false, budgetMinutes: null, budgetCents: null } : details;

/** Time already logged keeps its rate: the database sets it when the time is logged. */
export async function saveProject(tx: Db, member: Member, input: ProjectInput): Promise<string> {
  refuseUnlessManager(member);
  if (!(await clientOf(tx, member, input.clientId))) throw new Refusal("That client isn't there. Reload the page.");
  await refuseSameName(tx, input);
  await refuseSameCode(tx, member, input);
  const { id, clientId, priceCoversLogged, ...typed } = input;
  const details = settled(typed);
  if (!id) {
    const [added] = await tx
      .insert(projects)
      .values({ workspaceId: member.workspaceId, clientId, ...details })
      .returning({ id: projects.id });
    if (!added) throw new Error("The project was not saved");
    return added.id;
  }
  const [before] = await tx
    .select({ rateCents: projects.rateCents, fixedCents: projects.fixedCents })
    .from(projects)
    .where(eq(projects.id, id));
  if (before && details.fixedCents !== undefined && details.fixedCents !== before.fixedCents) {
    await refuseBilledPrice(tx, id);
  }
  const changed = await tx
    .update(projects)
    .set(details)
    .where(and(eq(projects.id, id), eq(projects.clientId, clientId), eq(projects.workspaceId, member.workspaceId)))
    .returning({ id: projects.id });
  if (!changed.length) throw new Refusal("That project can't be changed. Reload the page.");
  await priceUnpriced(tx, member.workspaceId, before?.rateCents, details.rateCents);
  if (details.fixedCents && priceCoversLogged) await coverLogged(tx, member, id);
  return id;
}

async function refuseBilledPrice(tx: Db, projectId: string) {
  const [billed] = await tx
    .select({ number: invoices.number })
    .from(billedPrices)
    .innerJoin(invoices, eq(invoices.id, billedPrices.invoiceId))
    .where(and(eq(billedPrices.projectId, projectId), isNull(billedPrices.releasedAt)));
  if (billed) throw new Refusal(`The price is already on ${billed.number ?? "a draft invoice"}, so it can't change.`);
}

/** Time from before there was a price, so the client isn't charged for it twice. */
async function coverLogged(tx: Db, member: Member, projectId: string) {
  await tx
    .update(timeEntries)
    .set({ billable: false })
    .where(
      and(
        eq(timeEntries.workspaceId, member.workspaceId),
        eq(timeEntries.projectId, projectId),
        eq(timeEntries.billable, true),
        sql`not exists (
          select 1 from ${billedTime} b where b.time_entry_id = ${timeEntries.id} and b.released_at is null
        )`,
      ),
    );
}

export async function refuseSameCode(tx: Db, member: Member, { id, code }: Pick<ProjectInput, "id" | "code">) {
  if (!code) return;
  const [other] = await tx
    .select({ name: projects.name, code: projects.code })
    .from(projects)
    .where(
      and(
        eq(projects.workspaceId, member.workspaceId),
        sql`lower(${projects.code}) = lower(${code})`,
        id ? ne(projects.id, id) : undefined,
      ),
    );
  if (other) throw new Refusal(`${other.name} already uses the code ${other.code}.`);
}

export async function refuseSameName(tx: Db, { id, clientId, name }: Pick<ProjectInput, "id" | "clientId" | "name">) {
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
export async function setProjectArchived(tx: Db, member: Member, id: string, archived: boolean): Promise<void> {
  refuseUnlessManager(member);
  const changed = await tx
    .update(projects)
    .set({ archivedAt: archived ? now() : null })
    .where(and(eq(projects.id, id), eq(projects.workspaceId, member.workspaceId)))
    .returning({ id: projects.id });
  if (!changed.length) throw new Refusal("That project can't be changed. Reload the page.");
}

const BAD_REPO = 'Enter the repository as "owner/name" or its github.com address.';
const GITHUB_ADDRESS = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)/i;
const REPO = /^[A-Za-z0-9-]{1,39}\/(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;

function repoName(text: string): string {
  const name = text
    .trim()
    .replace(GITHUB_ADDRESS, "")
    .replace(/\/$/, "")
    .replace(/\.git$/i, "");
  if (!REPO.test(name)) throw new Refusal(BAD_REPO);
  return name;
}

/** GitHub ignores capitals in a repository's name. */
const sameRepo = (name: string) => sql`lower(${repos.fullName}) = lower(${name})`;

export async function linkRepo(tx: Db, member: Member, projectId: string, fullName: string): Promise<void> {
  refuseUnlessManager(member);
  const name = repoName(fullName);
  const [linked] = await tx
    .select({ projectId: repos.projectId, fullName: repos.fullName, project: projects.name, client: clients.name })
    .from(repos)
    .innerJoin(projects, eq(projects.id, repos.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(and(eq(repos.workspaceId, member.workspaceId), sameRepo(name)));
  if (linked?.projectId === projectId) return;
  if (linked) throw new Refusal(`${linked.fullName} is already linked to ${linked.project} for ${linked.client}.`);
  const [project] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.workspaceId, member.workspaceId)));
  if (!project) throw new Refusal("That project isn't there. Reload the page.");
  await tx.insert(repos).values({ workspaceId: member.workspaceId, projectId, fullName: name });
}

export async function unlinkRepo(tx: Db, member: Member, projectId: string, fullName: string): Promise<void> {
  refuseUnlessManager(member);
  await tx
    .delete(repos)
    .where(
      and(eq(repos.workspaceId, member.workspaceId), eq(repos.projectId, projectId), sameRepo(repoName(fullName))),
    );
}
