import { useCallback, type CSSProperties } from "react";
import { monthStart, projectsWork } from "@/data/budgets";
import { listClients } from "@/data/clients";
import type { Tx } from "@/data/db";
import { filesOf } from "@/data/files";
import { latestTime } from "@/data/latest-time";
import type { Me } from "@/data/me";
import { notesOf } from "@/data/notes";
import { moneyOf, projectOf, termsOf, workByWeek } from "@/data/project-page";
import { tasksOf } from "@/data/tasks";
import { budgetUse, projectHeadline, stillToDo, type ProjectWork } from "@/domain/budget";
import { formatMoney, hourlyAmount } from "@/domain/money";
import { projectSky, type WeekWork } from "@/domain/project-sky";
import { formatMinutes, localDate } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { Link } from "@/ui/link";
import { PageTop } from "@/ui/page-top";
import { Unread } from "@/ui/unread";
import { Gone } from "../clients/gone";
import { Latest } from "../clients/latest";
import { Notes } from "../clients/notes";
import parts from "../clients/parts.module.css";
import { Files } from "../files/files";
import { ArchiveProject, ProjectButtons } from "./project-buttons";
import { Agreed, Money } from "./side";
import { Skyline } from "./skyline";
import { Tasks } from "./tasks";

async function load(tx: Tx, me: Me, now: Date, id: string) {
  const found = await projectOf(tx, id);
  const work = found && (await projectsWork(tx, me, now, { projectId: id })).get(id);
  if (!work) return null;
  const { project, client } = found;
  const monthly = project.budgetEvery === "month" && !project.archived;
  const owner = { clientId: client.id, projectId: id };
  const tasks = await tasksOf(tx, id);
  return {
    project,
    client,
    owner,
    work,
    today: localDate(now, me.timezone),
    currency: me.currency,
    weeks: await workByWeek(tx, id, monthly ? monthStart(me, now) : null),
    tasks: tasks.map(({ doneAt, ...task }) => ({ ...task, doneOn: doneAt && localDate(doneAt, me.timezone) })),
    time: await latestTime(tx, me, { projectId: id }, 8),
    money: await moneyOf(tx, project),
    terms: await termsOf(tx, id),
    notes: await notesOf(tx, me, owner),
    files: await filesOf(tx, me, owner),
    clients: await listClients(tx),
  };
}

export function ProjectScreen({ id }: { id: string }) {
  const { data, problem } = useLoad(useCallback((tx: Tx, me: Me, now: Date) => load(tx, me, now, id), [id]));
  if (data === null) return <Gone what="project" />;
  if (!data) return <Unread here="/clients" problem={problem} />;
  const { project, client, work, currency, today } = data;
  const log = `/time/log?client=${client.id}&project=${id}`;
  const headline = projectHeadline(work, currency);
  const use = budgetUse(work, currency);

  return (
    <main style={{ "--colour": `var(--${client.color})` } as CSSProperties}>
      <PageTop
        here="/clients"
        title={headline.title}
        attention={headline.attention ?? (use && use.used < 1 ? `It ${use.says}` : null)}
        action={
          <ProjectButtons
            project={project}
            clientId={client.id}
            clients={data.clients.filter((one) => !one.archived || one.id === client.id)}
          />
        }
      >
        <p className={parts.under}>
          {project.code ? `${project.code} for ` : "For "}
          <Link href={`/clients/${client.id}`}>{client.name}</Link>
          {project.archived ? ", archived" : null}. {headline.because}
        </p>
        <Picture work={work} weeks={data.weeks} color={client.color} currency={currency} />
      </PageTop>
      <div className={parts.two}>
        <div className={parts.main}>
          <Tasks projectId={id} tasks={data.tasks} currency={currency} log={log} />
          <Latest
            time={data.time}
            log={log}
            today={today}
            currency={currency}
            of="project"
            projectId={project.archived ? undefined : id}
          />
          {project.archived ? null : <ArchiveProject id={id} name={project.name} />}
        </div>
        <aside className={parts.side}>
          <Money money={data.money} project={project} currency={currency} />
          <Agreed project={project} budget={work.budget} terms={data.terms} currency={currency} />
          <Notes owner={data.owner} notes={data.notes} />
          <Files owner={data.owner} files={data.files} />
        </aside>
      </div>
    </main>
  );
}

type PictureProps = { work: ProjectWork; weeks: WeekWork[]; color: string; currency: string };

function Picture({ work, weeks, color, currency }: PictureProps) {
  const { budget, rateCents, finished } = work;
  const { minutes: agreed, says } = hoursIn(work, currency);
  const sky = projectSky({
    work: weeks,
    limitMinutes: agreed,
    stillMinutes: finished ? 0 : stillToDo(work.tasks).minutes,
  });
  if (!sky) return null;
  const rest =
    budget.kind === "hours" && !finished && sky.rest && rateCents ? hourlyAmount(sky.rest.minutes, rateCents) : 0;
  return (
    <Skyline
      sky={sky}
      color={color}
      limitSays={says}
      restWorth={rest ? formatMoney(rest, currency) : null}
      finished={finished}
    />
  );
}

/** The hours a project was given: its budget, or what a fixed price pays for at the usual rate. */
function hoursIn({ budget, rateCents }: ProjectWork, currency: string): { minutes: number | null; says: string } {
  if (budget.kind === "hours") return { minutes: budget.minutes, says: `${formatMinutes(budget.minutes)} agreed` };
  if (budget.kind !== "price" || !rateCents) return { minutes: null, says: "" };
  const minutes = Math.floor((budget.cents * 60) / rateCents);
  return { minutes, says: `${formatMoney(budget.cents, currency)} covers ${formatMinutes(minutes)}` };
}
