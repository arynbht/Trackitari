import { eq } from "drizzle-orm";
import { first, ownerOf, type testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import {
  billedPrices,
  billedTime,
  clients,
  invoiceLines,
  invoices,
  memberships,
  payments,
  personTerms,
  profiles,
  projects,
  tasks,
  timeEntries,
} from "@/db/schema";
import type { Member } from "../member";

type Database = Awaited<ReturnType<typeof testDatabase>>;

type Paper = {
  /** What its one line says it costs, before tax. */
  cents: number;
  date?: string;
  clientId?: string;
  entries?: string[];
  /** The project whose fixed price is on it. */
  price?: string;
  /** The invoice it gives money back on, for a credit. */
  credits?: string;
  taxBasisPoints?: number;
  discountCents?: number;
  sent?: boolean;
};

let numbers = 0;

/** A workspace with an owner and a member, and short ways to put work and money in it. */
export async function books(d: Database) {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const sam = await d.join(ws.id, "member");
  await d.db.update(profiles).set({ name: "Jordan Pike" }).where(eq(profiles.id, ws.owner));
  await d.db.update(profiles).set({ name: "Sam Whitlow" }).where(eq(profiles.id, sam));
  await d.db
    .update(memberships)
    .set({ createdAt: new Date("2026-01-01") })
    .where(eq(memberships.userId, ws.owner));
  const member: Member = { ...owner, userId: sam, role: "member", canManage: false };
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);

  const hour = (values: Partial<typeof timeEntries.$inferInsert> = {}, userId = ws.owner) =>
    d.as(userId, async (tx) => {
      const entry = { workspaceId: ws.id, userId, projectId: ws.projectId, workDate: "2026-12-09", minutes: 60 };
      return first(
        await tx
          .insert(timeEntries)
          .values({ ...entry, ...values })
          .returning(),
      ).id;
    });

  const project = (values: Partial<typeof projects.$inferInsert>) =>
    run(async (tx) => {
      const made = {
        workspaceId: ws.id,
        clientId: ws.clientId,
        name: "Website",
        billable: values.fixedCents == null,
        ...values,
      };
      return first(await tx.insert(projects).values(made).returning()).id;
    });

  /** Another client, at $200 an hour, with a project. */
  const harbor = () =>
    run(async (tx) => {
      const values = { workspaceId: ws.id, name: "Harbor Dental", color: "coral" as const, rateCents: 20000 };
      const { id } = first(await tx.insert(clients).values(values).returning());
      const made = { workspaceId: ws.id, clientId: id, name: "Booking" };
      return { clientId: id, projectId: first(await tx.insert(projects).values(made).returning()).id };
    });

  const task = (values: Partial<typeof tasks.$inferInsert>) =>
    run(async (tx) => {
      const made = { workspaceId: ws.id, projectId: ws.projectId, name: "Task", position: 1, ...values };
      return first(await tx.insert(tasks).values(made).returning()).id;
    });

  const invoice = (paper: Paper) =>
    run(async (tx) => {
      const { cents, date = "2026-12-10", entries = [], price, credits, sent = true } = paper;
      const on = { workspaceId: ws.id };
      const about = { ...on, clientId: paper.clientId ?? ws.clientId, issueDate: date, dueDate: "2099-01-01" };
      const { taxBasisPoints = 0, discountCents = 0 } = paper;
      const kind = credits ? ({ kind: "credit", creditsInvoiceId: credits } as const) : {};
      const values = { ...about, taxBasisPoints, discountCents, ...kind };
      const { id: invoiceId } = first(await tx.insert(invoices).values(values).returning());
      const line = { ...on, invoiceId, position: 1, description: "Work", amountCents: cents };
      const { id: lineId } = first(await tx.insert(invoiceLines).values(line).returning());
      for (const timeEntryId of entries) await tx.insert(billedTime).values({ ...on, invoiceId, timeEntryId });
      if (price) await tx.insert(billedPrices).values({ ...on, invoiceId, projectId: price, lineId });
      const number = `T-${++numbers}`;
      if (sent) await tx.update(invoices).set({ number, sentAt: new Date() }).where(eq(invoices.id, invoiceId));
      return invoiceId;
    });

  const pay = (invoiceId: string, amountCents: number, receivedOn = "2026-12-09") =>
    run((tx) => tx.insert(payments).values({ workspaceId: ws.id, invoiceId, amountCents, receivedOn, method: "bank" }));

  const terms = (userId: string, values: Partial<typeof personTerms.$inferInsert>) =>
    run((tx) => tx.insert(personTerms).values({ workspaceId: ws.id, userId, ...values }));

  const approve = (entryId: string) =>
    run((tx) =>
      tx.update(timeEntries).set({ approvedAt: new Date(), approvedBy: ws.owner }).where(eq(timeEntries.id, entryId)),
    );

  const asSam = <T>(work: (tx: Db) => Promise<T>) => d.as(sam, work);
  return { ws, owner, member, sam, run, asSam, hour, project, harbor, task, invoice, pay, terms, approve };
}

export const DECEMBER = { period: "this-month", from: "2026-12-01", to: "2026-12-31" } as const;
export const TODAY = "2026-12-09";
