import { listClients, type ClientSummary } from "@/data/clients";
import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import { formatMoney } from "@/domain/money";
import { useLoad } from "@/ui/app";
import { PageTop } from "@/ui/page-top";
import { Unread } from "@/ui/unread";
import { ClientList } from "./client-list";

const load = async (tx: Tx, me: Me) => ({ clients: await listClients(tx), currency: me.currency });

export function ClientsScreen({ params }: { params: URLSearchParams }) {
  const { data, problem } = useLoad(load);
  if (!data) return <Unread here="/clients" problem={problem} />;
  const { clients, currency } = data;
  return (
    <main>
      <PageTop here="/clients" title={headline(clients, currency)} />
      <ClientList clients={clients} currency={currency} asked={params.get("new")} />
    </main>
  );
}

function headline(clients: ClientSummary[], currency: string): string {
  if (!clients.length) return "You have no clients yet.";
  const unbilled = clients.reduce((sum, client) => sum + client.unbilledCents, 0);
  return unbilled ? `${formatMoney(unbilled, currency)} is not billed yet.` : "There is nothing to bill.";
}
