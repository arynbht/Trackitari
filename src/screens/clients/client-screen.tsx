import { useCallback, type CSSProperties } from "react";
import { projectsWork } from "@/data/budgets";
import { monthsOf, usualTerms, yearOf } from "@/data/client-year";
import { contactsOf } from "@/data/contacts";
import type { Tx } from "@/data/db";
import { filesOf } from "@/data/files";
import { latestTime } from "@/data/latest-time";
import type { Me } from "@/data/me";
import { notesOf } from "@/data/notes";
import { clientOf, projectsOf } from "@/data/projects";
import { unbilledByClient } from "@/data/unbilled";
import { budgetWarning } from "@/domain/budget";
import { clientSky } from "@/domain/client-sky";
import { formatMoney } from "@/domain/money";
import { localDate } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { PageTop } from "@/ui/page-top";
import { Unread } from "@/ui/unread";
import { Files } from "../files/files";
import { ChangeClient } from "./client-buttons";
import { Gone } from "./gone";
import { Latest } from "./latest";
import { Notes } from "./notes";
import parts from "./parts.module.css";
import { People } from "./people";
import { ProjectRows, type ProjectLine } from "./project-rows";
import { ThisYear, WhatYouAgreed } from "./side";
import { YearSky } from "./year-sky";

async function load(tx: Tx, me: Me, now: Date, id: string) {
  const client = await clientOf(tx, id);
  if (!client) return null;
  const today = localDate(now, me.timezone);
  const which = { clientId: client.id };
  const work = await projectsWork(tx, me, now, which);
  const waiting = await unbilledByClient(tx);
  return {
    client,
    today,
    currency: me.currency,
    projects: (await projectsOf(tx, client.id))
      .flatMap((project): ProjectLine[] => {
        const own = work.get(project.id);
        return own ? [{ project, work: own }] : [];
      })
      .sort((a, b) => Number(a.project.archived) - Number(b.project.archived)),
    months: clientSky(await monthsOf(tx, client.id, today), today),
    time: await latestTime(tx, me, which, 7),
    toBill: waiting.find((row) => row.clientId === client.id)?.cents ?? 0,
    year: await yearOf(tx, client.id, today),
    people: await contactsOf(tx, client.id),
    usual: await usualTerms(tx),
    notes: await notesOf(tx, me, which),
    files: await filesOf(tx, me, which),
  };
}

export function ClientScreen({ id }: { id: string }) {
  const { data, problem } = useLoad(useCallback((tx: Tx, me: Me, now: Date) => load(tx, me, now, id), [id]));
  if (data === null) return <Gone what="client" />;
  if (!data) return <Unread here="/clients" problem={problem} />;
  const { client, projects, months, time, today, toBill, currency } = data;

  return (
    <main style={{ "--colour": `var(--${client.color})` } as CSSProperties}>
      <PageTop
        here="/clients"
        title={
          toBill
            ? `${client.name} has ${formatMoney(toBill, currency)} to bill.`
            : `${client.name} has nothing to bill.`
        }
        attention={projects.map(({ work }) => budgetWarning(work, currency)).find(Boolean) ?? null}
        action={
          <div className={parts.acts}>
            <ChangeClient client={client} look="second" />
          </div>
        }
      >
        <YearSky months={months} currency={currency} />
      </PageTop>
      <div className={parts.two}>
        <div className={parts.main}>
          <ProjectRows clientId={client.id} projects={projects} currency={currency} />
          <Latest time={time} log={`/time/log?client=${client.id}`} today={today} currency={currency} of="client" />
        </div>
        <aside className={parts.side}>
          <ThisYear year={data.year} clientId={client.id} currency={currency} />
          <People clientId={client.id} people={data.people} />
          <WhatYouAgreed client={client} usual={data.usual} currency={currency} />
          <Notes owner={{ clientId: client.id }} notes={data.notes} />
          <Files owner={{ clientId: client.id }} files={data.files} />
        </aside>
      </div>
    </main>
  );
}
