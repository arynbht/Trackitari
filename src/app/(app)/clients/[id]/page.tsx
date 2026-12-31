import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { asUser } from "@/db/client";
import { formatMoney } from "@/domain/money";
import { requireMember } from "@/server/member";
import { clientOf, projectsOf, type ProjectSummary } from "@/server/projects";
import { PageTop } from "@/ui/page-top";
import { ProjectRows } from "./project-rows";

export const metadata: Metadata = { title: "Client" };

export default async function ClientPage({ params }: PageProps<"/clients/[id]">) {
  const member = await requireMember();
  const { id } = await params;
  const { client, projects } = await asUser(member.userId, async (tx) => {
    const client = await clientOf(tx, member, id);
    return { client, projects: client ? await projectsOf(tx, member, client.id) : [] };
  });
  if (!client) notFound();

  return (
    <main>
      <PageTop here="/clients" title={headline(client.name, projects, member.currency)} />
      <ProjectRows client={client} projects={projects} currency={member.currency} canManage={member.canManage} />
    </main>
  );
}

/** A member has no amounts to bill, so their headline counts the projects. */
function headline(name: string, projects: ProjectSummary[], currency: string): string {
  if (projects.some((project) => project.unbilledCents === null)) {
    const open = projects.filter((project) => !project.archived).length;
    return `${name} has ${open} ${open === 1 ? "project" : "projects"}.`;
  }
  const unbilled = projects.reduce((sum, project) => sum + (project.unbilledCents ?? 0), 0);
  return unbilled ? `${name} has ${formatMoney(unbilled, currency)} to bill.` : `${name} has nothing to bill.`;
}
