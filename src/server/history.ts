import "server-only";
import { and, asc, eq, or, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { auditLog, profiles } from "@/db/schema";
import type { HistoryRow } from "@/domain/history";
import { localDate } from "@/domain/time";
import type { Member } from "./member";

function nameOf(actorId: string | null, person: { name: string | null; email: string | null }): string {
  if (!actorId) return "The app";
  // The database hides the profile of someone who is no longer a teammate.
  return person.name || person.email || "Someone who has left";
}

/** Every write to an invoice and its payments, oldest first. Only owners and managers get any. */
export async function historyOf(tx: Db, member: Member, invoiceId: string): Promise<HistoryRow[]> {
  if (!member.canManage) return [];
  const found = await tx
    .select({
      table: auditLog.tableName,
      action: auditLog.action,
      before: auditLog.before,
      after: auditLog.after,
      at: auditLog.at,
      actorId: auditLog.actorId,
      name: profiles.name,
      email: profiles.email,
    })
    .from(auditLog)
    .leftJoin(profiles, eq(profiles.id, auditLog.actorId))
    .where(
      and(
        eq(auditLog.workspaceId, member.workspaceId),
        or(
          and(eq(auditLog.tableName, "invoices"), eq(auditLog.rowId, invoiceId)),
          and(
            eq(auditLog.tableName, "payments"),
            sql`coalesce(${auditLog.after}, ${auditLog.before}) ->> 'invoice_id' = ${invoiceId}`,
          ),
        ),
      ),
    )
    .orderBy(asc(auditLog.at), asc(auditLog.id));
  return found.map(({ at, name, email, ...row }) => ({
    ...row,
    date: localDate(at, member.timezone),
    by: nameOf(row.actorId, { name, email }),
  }));
}
