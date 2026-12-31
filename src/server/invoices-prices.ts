import "server-only";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { billedPrices, clients, invoiceLines, projects } from "@/db/schema";
import { Refusal } from "./action";
import { holdClient, openDraft } from "./invoices";
import type { Member } from "./member";

export type Price = { projectId: string; projectName: string; clientId: string; clientName: string; cents: number };

/** Fixed prices that are on no live invoice. Archived projects are in it, because finished work is when a price is due. */
export async function pricesToBill(tx: Db, member: Member, clientId?: string): Promise<Price[]> {
  if (!member.canManage) return [];
  return tx
    .select({
      projectId: projects.id,
      projectName: projects.name,
      clientId: clients.id,
      clientName: clients.name,
      cents: sql<number>`${projects.fixedCents}`.mapWith(Number),
    })
    .from(projects)
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(billedPrices, and(eq(billedPrices.projectId, projects.id), isNull(billedPrices.releasedAt)))
    .where(
      and(
        eq(projects.workspaceId, member.workspaceId),
        clientId ? eq(projects.clientId, clientId) : undefined,
        isNotNull(projects.fixedCents),
        isNull(billedPrices.id),
      ),
    )
    .orderBy(asc(clients.name), asc(projects.name), asc(projects.id));
}

/** Puts a project's fixed price on its client's draft, the open one or a new one. Returns that invoice. */
export async function billPrice(tx: Db, member: Member, projectId: string, now: Date): Promise<string> {
  const gone = "That project has no fixed price any more. Reload the page.";
  const [found] = await tx
    .select({ clientId: projects.clientId })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.workspaceId, member.workspaceId)));
  if (!found) throw new Refusal(gone);
  await holdClient(tx, member, found.clientId);
  // Read again now that the client is held, so two people can't both find it not billed.
  const price = (await pricesToBill(tx, member, found.clientId)).find((row) => row.projectId === projectId);
  if (!price) throw new Refusal("This price is on an invoice already, or the project has none any more.");
  const draft = await openDraft(tx, member, found.clientId, now);
  const { workspaceId } = member;
  const [line] = await tx
    .insert(invoiceLines)
    .values({
      workspaceId,
      invoiceId: draft.id,
      heading: price.projectName,
      position: sql`(select coalesce(max(position), 0) + 1 from public.invoice_lines where invoice_id = ${draft.id})`,
      description: "Fixed price",
      amountCents: price.cents,
    })
    .returning({ id: invoiceLines.id });
  await tx.insert(billedPrices).values({ workspaceId, invoiceId: draft.id, projectId, lineId: line?.id });
  return draft.id;
}
