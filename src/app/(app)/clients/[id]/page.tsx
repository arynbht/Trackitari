import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { asUser, type Db } from "@/db/client";
import { budgetWarning } from "@/domain/budget";
import { clientSky } from "@/domain/client-sky";
import { formatMoney } from "@/domain/money";
import { formatDate, localDate } from "@/domain/time";
import { projectsWork } from "@/server/budgets";
import { billsOf, linkWorksUntil, monthsOf, repeatingBills, usualTerms, yearOf, type Bill } from "@/server/client-year";
import { now } from "@/server/clock";
import { contactsOf } from "@/server/contacts";
import { filesOf } from "@/server/files";
import { latestTime } from "@/server/latest-time";
import { requireMember, type Member } from "@/server/member";
import { notesOf } from "@/server/notes";
import { clientOf, projectsOf } from "@/server/projects";
import { unbilledByClient } from "@/server/unbilled";
import { PageTop } from "@/ui/page-top";
import { DraftButton } from "../../money/draft-button";
import { Files } from "../_parts/files";
import { Latest } from "../_parts/latest";
import { Notes } from "../_parts/notes";
import parts from "../_parts/parts.module.css";
import { Bills } from "./bills";
import { ChangeClient } from "./client-buttons";
import { People } from "./people";
import { ProjectRows, type ProjectLine } from "./project-rows";
import { ThisYear, WhatYouAgreed } from "./side";
import { TheirPage } from "./their-page";
import { YearSky } from "./year-sky";

export const metadata: Metadata = { title: "Client" };

async function factsOf(tx: Db, member: Member, id: string, today: string) {
  const client = await clientOf(tx, member, id);
  if (!client) return null;
  const which = { clientId: client.id };
  const work = await projectsWork(tx, member, which);
  const projects = await projectsOf(tx, member, client.id);
  return {
    client,
    projects: projects
      .flatMap((project): ProjectLine[] => {
        const own = work.get(project.id);
        return own ? [{ project, work: own }] : [];
      })
      .sort((a, b) => Number(a.project.archived) - Number(b.project.archived)),
    months: clientSky(await monthsOf(tx, member, client.id, today), today, !member.canManage),
    time: await latestTime(tx, member, which, 7),
    side: member.canManage ? await managed(tx, member, client.id) : null,
  };
}

/** What only an owner or a manager is shown. */
async function managed(tx: Db, member: Member, clientId: string) {
  const bills = await billsOf(tx, member, clientId);
  const waiting = await unbilledByClient(tx, member.workspaceId);
  return {
    bills,
    toBill: waiting.find((row) => row.clientId === clientId)?.cents ?? 0,
    year: await yearOf(tx, member, clientId, bills),
    people: await contactsOf(tx, member, clientId),
    usual: await usualTerms(tx, member),
    repeating: await repeatingBills(tx, member, clientId),
    until: await linkWorksUntil(tx, member, clientId),
    files: await filesOf(tx, member, { clientId }),
    notes: await notesOf(tx, member, { clientId }),
  };
}

export default async function ClientPage({ params }: PageProps<"/clients/[id]">) {
  const member = await requireMember();
  const { id } = await params;
  const { currency, timezone } = member;
  const today = localDate(now(), timezone);
  const facts = await asUser(member.userId, (tx) => factsOf(tx, member, id, today));
  if (!facts) notFound();
  const { client, projects, months, time, side } = facts;
  const { bills, toBill, year } = side ?? { bills: [], toBill: 0, year: null };
  const owner = { clientId: client.id };

  return (
    <main style={{ "--colour": `var(--${client.color})` } as CSSProperties}>
      <PageTop
        here="/clients"
        title={side ? billing(client.name, toBill, currency) : counted(client.name, projects)}
        attention={side ? needsLooking(bills, projects, currency) : null}
        action={
          side ? (
            <div className={parts.acts}>
              <ChangeClient client={client} look="second" />
              {toBill ? <DraftButton clientId={client.id} clientName={client.name} look="main" /> : null}
            </div>
          ) : null
        }
      >
        <YearSky months={months} currency={currency} own={!side} />
      </PageTop>
      <div className={`${parts.two} ${side ? "" : parts.one}`}>
        <div className={parts.main}>
          <ProjectRows clientId={client.id} projects={projects} currency={currency} canManage={side !== null} />
          <Latest
            time={time}
            log={`/time/log?client=${client.id}` as Route}
            today={today}
            currency={currency}
            of="client"
            own={!side}
          />
          {side ? <Bills clientId={client.id} bills={bills} today={today} /> : null}
        </div>
        {side ? (
          <aside className={parts.side}>
            {year ? <ThisYear year={year} currency={currency} /> : null}
            <People clientId={client.id} people={side.people} />
            <WhatYouAgreed client={client} usual={side.usual} repeating={side.repeating} currency={currency} />
            <TheirPage clientId={client.id} name={client.name} until={side.until} />
            <Files
              owner={owner}
              files={side.files.map(({ id, name, createdAt }) => ({
                id,
                name,
                day: formatDate(localDate(createdAt, timezone)),
                canDelete: true,
              }))}
            />
            <Notes owner={owner} notes={side.notes} />
          </aside>
        ) : null}
      </div>
    </main>
  );
}

/** Late money comes first, then a project that is over its budget or won't fit in it. */
function needsLooking(bills: Bill[], projects: ProjectLine[], currency: string): string | null {
  const late = bills.filter((bill) => bill.status === "overdue");
  const [first] = late;
  if (first) {
    const sum = late.reduce((total, bill) => total + bill.balanceCents, 0);
    return `${formatMoney(sum, first.currency)} is late.`;
  }
  return projects.map(({ work }) => budgetWarning(work, currency)).find(Boolean) ?? null;
}

const billing = (name: string, cents: number, currency: string) =>
  cents ? `${name} has ${formatMoney(cents, currency)} to bill.` : `${name} has nothing to bill.`;

/** A member has no amounts to bill, so their headline counts the projects. */
function counted(name: string, projects: ProjectLine[]): string {
  const open = projects.filter(({ project }) => !project.archived).length;
  return `${name} has ${open} ${open === 1 ? "project" : "projects"}.`;
}
