import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { asUser } from "@/db/client";
import { localDate } from "@/domain/time";
import { listClients } from "@/server/clients";
import { now } from "@/server/clock";
import { estimateOf } from "@/server/estimates";
import { requireMember } from "@/server/member";
import { PageTop } from "@/ui/page-top";
import { EstimateEditor } from "../estimate-editor";

export const metadata: Metadata = { title: "Estimate" };

/** `id` is "new" for one that hasn't been saved yet. */
export default async function EstimatePage({ params, searchParams }: PageProps<"/money/estimates/[id]">) {
  const { id } = await params;
  const { saved } = await searchParams;
  const member = await requireMember();
  if (!member.canManage) {
    return <PageTop here="/money" title="Only owners and managers can see invoices." />;
  }
  const { estimate, clients } = await asUser(member.userId, async (tx) => ({
    estimate: id === "new" ? null : await estimateOf(tx, member, id),
    clients: await listClients(tx, member),
  }));
  if (id !== "new" && !estimate) notFound();

  return (
    <EstimateEditor
      key={id}
      estimate={estimate}
      clients={clients.filter((client) => !client.archived || client.id === estimate?.clientId)}
      currency={member.currency}
      today={localDate(now(), member.timezone)}
      justSaved={saved === "1"}
    />
  );
}
