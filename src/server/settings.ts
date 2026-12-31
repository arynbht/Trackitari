import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { invoices, profiles, workspaces } from "@/db/schema";
import { Refusal } from "./action";
import type { Member } from "./member";
import { priceUnpriced } from "./rates";
import { CURRENCIES } from "@/domain/money";

export type ProfileSettings = { name: string; timezone: string; githubLogin: string };

export type WorkspaceSettings = {
  name: string;
  address: string;
  currency: string;
  timezone: string;
  /** Null when there is no usual rate. */
  defaultRateCents: number | null;
  paymentTermsDays: number;
  invoicePrefix: string;
  invoiceFooter: string;
  /** Null when time is charged to the minute. */
  roundMinutes: number | null;
  /** Tenths of a cent. Null until someone sets it. */
  mileRateTenths: number | null;
  /** Whether commit titles may be sent to Claude to be written up as a note. */
  claudeNotes: boolean;
};

export type Settings = {
  profile: ProfileSettings;
  /** Null for anyone who isn't an owner. */
  business: (WorkspaceSettings & { nextInvoiceNumber: number }) | null;
};

const GITHUB_LOGIN = /^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/;

export async function loadSettings(tx: Db, member: Member): Promise<Settings> {
  const [profile] = await tx
    .select({ name: profiles.name, timezone: profiles.timezone, githubLogin: profiles.githubLogin })
    .from(profiles)
    .where(eq(profiles.id, member.userId));
  if (!profile) throw new Error("The signed-in person has no profile");
  return { profile, business: member.role === "owner" ? await businessOf(tx, member.workspaceId) : null };
}

async function businessOf(tx: Db, workspaceId: string) {
  const [business] = await tx
    .select({
      name: workspaces.name,
      address: workspaces.address,
      currency: workspaces.currency,
      timezone: workspaces.timezone,
      defaultRateCents: workspaces.defaultRateCents,
      paymentTermsDays: workspaces.paymentTermsDays,
      invoicePrefix: workspaces.invoicePrefix,
      invoiceFooter: workspaces.invoiceFooter,
      roundMinutes: workspaces.roundMinutes,
      mileRateTenths: workspaces.mileRateTenths,
      claudeNotes: workspaces.claudeNotes,
      nextInvoiceNumber: workspaces.nextInvoiceNumber,
    })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  if (!business) throw new Error("The open workspace was not found");
  return business;
}

/** Changes only the settings given. The database lets nobody but an owner do it. */
export async function saveWorkspace(tx: Db, member: Member, input: Partial<WorkspaceSettings>): Promise<void> {
  if (input.timezone !== undefined) refuseUnknownTimeZone(input.timezone);
  if (input.currency !== undefined) refuseUnknownCurrency(input.currency);
  const mine = eq(workspaces.id, member.workspaceId);
  const [before] = await tx
    .select({ rateCents: workspaces.defaultRateCents, currency: workspaces.currency })
    .from(workspaces)
    .where(mine);
  if (input.currency !== undefined && input.currency !== before?.currency) await refuseOpenDrafts(tx, member);
  const changed = await tx.update(workspaces).set(input).where(mine).returning({ id: workspaces.id });
  if (!changed.length) throw new Refusal("Only an owner can change the business and invoice settings.");
  await priceUnpriced(tx, member.workspaceId, before?.rateCents, input.defaultRateCents);
}

/** A draft keeps the currency it was begun in, and the next hours would go on it. */
async function refuseOpenDrafts(tx: Db, { workspaceId }: Member) {
  const drafts = await tx.$count(invoices, and(eq(invoices.workspaceId, workspaceId), isNull(invoices.sentAt)));
  if (drafts) throw new Refusal("Send or delete your draft invoices before you change the currency.");
}

export async function saveProfile(tx: Db, member: Member, input: ProfileSettings): Promise<void> {
  refuseUnknownTimeZone(input.timezone);
  refuseBadGithubLogin(input.githubLogin);
  const changed = await tx
    .update(profiles)
    .set(input)
    .where(eq(profiles.id, member.userId))
    .returning({ id: profiles.id });
  if (!changed.length) throw new Refusal("That didn't save. Reload the page.");
}

/** Asks Intl rather than its list, which leaves out "UTC" and older names a browser may report. */
function refuseUnknownTimeZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new Refusal("Choose a time zone from the list.");
  }
}

function refuseUnknownCurrency(currency: string) {
  if (!CURRENCIES.includes(currency)) throw new Refusal("Choose a currency from the list.");
}

function refuseBadGithubLogin(login: string) {
  if (!login) return;
  if (login.length > 39 || !GITHUB_LOGIN.test(login)) {
    throw new Refusal(
      "A GitHub username is up to 39 letters, numbers and single hyphens, with no hyphen at either end.",
    );
  }
}
