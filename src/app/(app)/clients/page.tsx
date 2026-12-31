import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { formatMoney } from "@/domain/money";
import { listClients, type ClientSummary } from "@/server/clients";
import { requireMember, type Member } from "@/server/member";
import { PageTop } from "@/ui/page-top";
import { ClientList } from "./client-list";

export const metadata: Metadata = { title: "Clients" };

export default async function ClientsPage() {
  const member = await requireMember();
  const clients = await asUser(member.userId, (tx) => listClients(tx, member));

  return (
    <main>
      <PageTop here="/clients" title={headline(clients, member)} />
      <ClientList clients={clients} currency={member.currency} canManage={member.canManage} />
    </main>
  );
}

/** A member sees only their own hours and no invoices, so their headline counts clients. */
function headline(clients: ClientSummary[], { canManage, currency }: Member): string {
  if (!clients.length) return "You have no clients yet.";
  if (!canManage) {
    const active = clients.filter((client) => !client.archived).length;
    return `You have ${active} ${active === 1 ? "client" : "clients"}.`;
  }
  const unbilled = clients.reduce((sum, client) => sum + client.unbilledCents, 0);
  return unbilled
    ? `${formatMoney(unbilled, currency)} is not billed yet.`
    : "Everything you have finished is on an invoice.";
}
