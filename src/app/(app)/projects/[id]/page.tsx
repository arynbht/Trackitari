import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { asUser, type Db } from "@/db/client";
import { ownHeadline, projectHeadline, stillToDo, type ProjectWork } from "@/domain/budget";
import { formatMoney, hourlyAmount } from "@/domain/money";
import { projectSky, type WeekWork } from "@/domain/project-sky";
import { formatDate, formatMinutes, localDate } from "@/domain/time";
import { monthStart, projectsWork } from "@/server/budgets";
import { listClients } from "@/server/clients";
import { now } from "@/server/clock";
import { filesOf } from "@/server/files";
import { latestTime } from "@/server/latest-time";
import { requireMember, type Member } from "@/server/member";
import { notesOf } from "@/server/notes";
import { costsOf, moneyOf, peopleOn, projectOf, termsOf, warnsAt, workByWeek } from "@/server/project-page";
import { personRates } from "@/server/rates";
import { tasksOf } from "@/server/tasks";
import { teamOf } from "@/server/teammates";
import { PageTop } from "@/ui/page-top";
import { Files } from "../../clients/_parts/files";
import { Latest } from "../../clients/_parts/latest";
import { Notes } from "../../clients/_parts/notes";
import parts from "../../clients/_parts/parts.module.css";
import { ArchiveProject, ProjectButtons } from "./project-buttons";
import { Repositories } from "./repositories";
import { Agreed, Costs, Money } from "./side";
import { Skyline } from "./skyline";
import { Tasks } from "./tasks";
import { Who } from "./who";

export const metadata: Metadata = { title: "Project" };

async function factsOf(tx: Db, member: Member, id: string) {
  const found = await projectOf(tx, member, id);
  const work = found && (await projectsWork(tx, member, { projectId: id })).get(id);
  if (!work) return null;
  const { project, client } = found;
  const monthly = project.budgetEvery === "month" && !project.archived;
  const owner = { clientId: client.id, projectId: id };
  return {
    project,
    client,
    owner,
    work,
    weeks: await workByWeek(tx, member, id, monthly ? monthStart(member) : null),
    warnMinutes: await warnsAt(tx, member, project),
    tasks: await tasksOf(tx, member, id),
    team: await teamOf(tx, member),
    people: await peopleOn(tx, member, id),
    rates: await personRates(tx, member, id),
    time: await latestTime(tx, member, { projectId: id }, 8),
    money: await moneyOf(tx, member, project),
    terms: await termsOf(tx, member, id),
    costs: await costsOf(tx, member, id),
    files: await filesOf(tx, member, owner),
    notes: await notesOf(tx, member, owner),
    clients: member.canManage ? await listClients(tx, member) : [],
  };
}

export default async function ProjectPage({ params }: PageProps<"/projects/[id]">) {
  const member = await requireMember();
  const { id } = await params;
  const facts = await asUser(member.userId, (tx) => factsOf(tx, member, id));
  if (!facts) notFound();
  const { project, client, owner, work, money, terms, rates } = facts;
  const { canManage, currency, timezone, userId } = member;
  const dayOf = (instant: Date) => localDate(instant, timezone);
  const log = `/time/log?client=${client.id}&project=${id}` as Route;
  const toFinish = facts.tasks.filter((task) => task.assignedTo === userId && !task.doneAt).length;
  const headline = canManage
    ? projectHeadline(work, currency)
    : ownHeadline(project.name, work.allMinutes, project.archived ? 0 : toFinish);

  return (
    <main style={{ "--colour": `var(--${client.color})` } as CSSProperties}>
      <PageTop
        here="/clients"
        title={headline.title}
        attention={headline.attention}
        action={
          <ProjectButtons
            project={project}
            clientId={client.id}
            clients={facts.clients.filter((one) => !one.archived || one.id === client.id)}
            canManage={canManage}
          />
        }
      >
        <p className={parts.under}>
          {project.code ? `${project.code} for ` : "For "}
          <Link href={`/clients/${client.id}` as Route}>{client.name}</Link>
          {project.archived ? ", archived" : null}. {headline.because}
        </p>
        <Picture
          work={work}
          weeks={facts.weeks}
          warnMinutes={facts.warnMinutes}
          color={client.color}
          currency={currency}
          own={!canManage}
        />
      </PageTop>
      <div className={parts.two}>
        <div className={parts.main}>
          <Tasks
            projectId={id}
            tasks={facts.tasks.map(({ doneAt, ...task }) => ({ ...task, doneOn: doneAt && dayOf(doneAt) }))}
            team={facts.team}
            currency={currency}
            canManage={canManage}
            log={log}
          />
          {canManage ? (
            <Who
              projectId={id}
              people={facts.people}
              rates={rates}
              usualCents={terms && project.billable ? terms.rateCents : null}
              currency={currency}
              log={log}
            />
          ) : null}
          <Latest
            time={facts.time}
            log={log}
            today={localDate(now(), timezone)}
            currency={currency}
            of="project"
            own={!canManage}
            projectId={project.archived ? undefined : id}
          />
          {canManage && !project.archived ? <ArchiveProject id={id} name={project.name} /> : null}
        </div>
        <aside className={parts.side}>
          {money ? <Money money={money} client={client} project={project} currency={currency} /> : null}
          <Agreed project={project} budget={work.budget} terms={terms} rates={rates} currency={currency} />
          <Repositories projectId={id} repos={project.repos} canManage={canManage} />
          {canManage ? <Costs costs={facts.costs} projectId={id} currency={currency} /> : null}
          <Files
            owner={owner}
            files={facts.files.map(({ id, name, createdAt, uploadedBy }) => ({
              id,
              name,
              day: formatDate(dayOf(createdAt)),
              canDelete: canManage || uploadedBy === userId,
            }))}
          />
          <Notes owner={owner} notes={facts.notes} />
        </aside>
      </div>
    </main>
  );
}

type PictureProps = {
  work: ProjectWork;
  weeks: WeekWork[];
  warnMinutes: number | null;
  color: string;
  currency: string;
  own: boolean;
};

/** A member's picture is only their own hours, so nothing in it stands for the whole budget. */
function Picture({ work, weeks, warnMinutes, color, currency, own }: PictureProps) {
  const { budget, rateCents, finished } = work;
  const { minutes: agreed, says } = hoursIn(work, currency);
  const sky = projectSky({
    work: weeks,
    limitMinutes: own ? null : agreed,
    stillMinutes: own || finished ? 0 : stillToDo(work.tasks).minutes,
    warnMinutes: finished ? null : warnMinutes,
    even: own,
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
      warnMinutes={warnMinutes}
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
