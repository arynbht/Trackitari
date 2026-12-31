import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { asUser } from "@/db/client";
import { formatMoney } from "@/domain/money";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { listInvoices, type InvoiceRow } from "@/server/invoices";
import { requireMember } from "@/server/member";
import { clientOf, projectsOf, type ProjectSummary } from "@/server/projects";
import { unbilledByClient } from "@/server/unbilled";
import { PageTop } from "@/ui/page-top";
import { DraftButton } from "../../money/draft-button";
import { DuePicture } from "../../money/due-picture";
import { InvoiceRows } from "../../money/invoice-rows";
import styles from "./client.module.css";
import { ProjectRows } from "./project-rows";

export const metadata: Metadata = { title: "Client" };

export default async function ClientPage({ params }: PageProps<"/clients/[id]">) {
  const member = await requireMember();
  const { id } = await params;
  const { client, projects, invoices, toBill } = await asUser(member.userId, async (tx) => {
    const client = await clientOf(tx, member, id);
    if (!client) return { client };
    const waiting = member.canManage ? await unbilledByClient(tx, member.workspaceId) : [];
    return {
      client,
      projects: await projectsOf(tx, member, client.id),
      invoices: member.canManage ? await listInvoices(tx, member, client.id) : [],
      toBill: waiting.find((row) => row.clientId === client.id)?.cents ?? 0,
    };
  });
  if (!client) notFound();

  const open = invoices.filter((i) => i.status === "sent" || i.status === "overdue");
  const today = localDate(now(), member.timezone);

  return (
    <main>
      <PageTop
        here="/clients"
        title={member.canManage ? billing(client.name, toBill, member.currency) : counted(client.name, projects)}
        attention={owes(open)}
        action={toBill ? <DraftButton clientId={client.id} clientName={client.name} look="main" /> : null}
      >
        {open.length ? <DuePicture rows={open} today={today} currency={member.currency} /> : null}
      </PageTop>
      <ProjectRows client={client} projects={projects} currency={member.currency} canManage={member.canManage} />
      {member.canManage ? (
        <section className={styles.bills}>
          <h2>Invoices</h2>
          {invoices.length ? (
            <InvoiceRows invoices={invoices} today={today} named={false} />
          ) : (
            <p>None yet. Finished work waits here until you draft the first one.</p>
          )}
        </section>
      ) : null}
    </main>
  );
}

/** The part that is late, or nothing. */
function owes(open: InvoiceRow[]): string | null {
  const late = open.filter((invoice) => invoice.status === "overdue");
  const [first] = late;
  if (!first) return null;
  return `${formatMoney(
    late.reduce((sum, invoice) => sum + invoice.balanceCents, 0),
    first.currency,
  )} is late.`;
}

const billing = (name: string, cents: number, currency: string) =>
  cents ? `${name} has ${formatMoney(cents, currency)} to bill.` : `${name} has nothing to bill.`;

/** A member has no amounts to bill, so their headline counts the projects. */
function counted(name: string, projects: ProjectSummary[]): string {
  const open = projects.filter((project) => !project.archived).length;
  return `${name} has ${open} ${open === 1 ? "project" : "projects"}.`;
}
