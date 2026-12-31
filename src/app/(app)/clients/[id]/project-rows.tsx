"use client";

import { useState, useTransition } from "react";
import { formatMoney } from "@/domain/money";
import { formatMinutes } from "@/domain/time";
import type { ClientDetails, ProjectSummary } from "@/server/projects";
import { Button } from "@/ui/button";
import { Empty, Problem } from "@/ui/notice";
import { ClientDialog } from "../client-dialog";
import { setArchived } from "./actions";
import styles from "./client.module.css";
import { ProjectDialog } from "./project-dialog";

type Props = { client: ClientDetails; projects: ProjectSummary[]; currency: string; canManage: boolean };

/** The window that is open: the client's, a new project's, or one project's by its id. */
type Open = { kind: "client" } | { kind: "new" } | { kind: "project"; id: string } | null;

export function ProjectRows({ client, projects, currency, canManage }: Props) {
  const [open, setOpen] = useState<Open>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const shown = projects.filter((project) => showArchived || !project.archived);
  const editing = open?.kind === "project" ? projects.find((project) => project.id === open.id) : undefined;
  const close = () => setOpen(null);
  const addButton = (label: string) =>
    canManage ? (
      <Button look="main" onClick={() => setOpen({ kind: "new" })}>
        {label}
      </Button>
    ) : null;

  const archive = (id: string, archived: boolean) =>
    startSaving(async () => {
      const result = await setArchived({ id, archived });
      setError(result.ok ? null : result.error);
    });

  return (
    <section className={styles.sheet}>
      <div className={styles.head}>
        <h2>Projects</h2>
        {canManage ? (
          <div className={styles.headActions}>
            <Button onClick={() => setOpen({ kind: "client" })}>Change client</Button>
            {projects.length ? addButton("Add a project") : null}
          </div>
        ) : null}
      </div>
      <Problem>{error}</Problem>
      {shown.length ? (
        <ul>
          {shown.map((project) => (
            <ProjectRow key={project.id} project={project} client={client} currency={currency} showMoney={canManage}>
              {canManage ? (
                <span className={styles.actions}>
                  <Button
                    look="text"
                    aria-label={`Change ${project.name}`}
                    onClick={() => setOpen({ kind: "project", id: project.id })}
                  >
                    Change
                  </Button>
                  <Button
                    look="text"
                    aria-label={`${project.archived ? "Bring back" : "Archive"} ${project.name}`}
                    disabled={saving}
                    onClick={() => archive(project.id, !project.archived)}
                  >
                    {project.archived ? "Bring back" : "Archive"}
                  </Button>
                </span>
              ) : null}
            </ProjectRow>
          ))}
        </ul>
      ) : projects.length ? (
        <p className={styles.none}>Every project here is archived.</p>
      ) : (
        <Empty action={addButton("Add your first project")}>
          {canManage
            ? "Time is logged against a project, so add one."
            : "An owner or a manager adds projects. None are here yet."}
        </Empty>
      )}
      {projects.some((project) => project.archived) ? (
        <Button look="text" className={styles.toggle} onClick={() => setShowArchived(!showArchived)}>
          {showArchived ? "Hide archived" : "Show archived"}
        </Button>
      ) : null}
      <ClientDialog open={open?.kind === "client"} onClose={close} client={client} />
      <ProjectDialog
        open={open?.kind === "new" || editing !== undefined}
        onClose={close}
        clientId={client.id}
        project={editing}
      />
    </section>
  );
}

type RowProps = {
  project: ProjectSummary;
  client: ClientDetails;
  currency: string;
  showMoney: boolean;
  children: React.ReactNode;
};

function ProjectRow({ project, client, currency, showMoney, children }: RowProps) {
  const rate =
    project.rateCents !== null
      ? `${formatMoney(project.rateCents, currency)} an hour`
      : client.rateCents !== null
        ? "At the client's rate"
        : "At your usual rate";
  const facts = [
    project.billable ? (showMoney ? rate : null) : "Not billable",
    project.archived ? "Archived" : null,
  ].filter(Boolean);

  return (
    <li className={styles.row}>
      <span className={styles.who}>
        <b>{project.name}</b>
        {facts.length ? <small>{facts.join(", ")}</small> : null}
        {project.repos.map((name) => (
          <small key={name}>{name}</small>
        ))}
      </span>
      {showMoney ? (
        <Budget minutes={project.minutes} budget={project.budgetMinutes} color={client.color} />
      ) : (
        <OwnHours minutes={project.minutes} budget={project.budgetMinutes} />
      )}
      {project.unbilledCents !== null && showMoney ? (
        <span className={styles.unbilled}>
          <b>{formatMoney(project.unbilledCents, currency)}</b> not billed
        </span>
      ) : null}
      {children}
    </li>
  );
}

function Budget({ minutes, budget, color }: { minutes: number; budget: number | null; color: string }) {
  if (budget === null) return <span className={styles.budget}>{formatMinutes(minutes)} logged</span>;
  const over = minutes - budget;
  return (
    <span className={styles.budget}>
      <span className={styles.track} data-bar aria-hidden="true">
        <i style={{ width: `${Math.min(100, (minutes / budget) * 100)}%`, background: `var(--${color})` }} />
      </span>
      <span>
        {formatMinutes(minutes)} of {formatMinutes(budget)}
        {over > 0 ? (
          <>
            , <em>{formatMinutes(over)} over</em>
          </>
        ) : null}
      </span>
    </span>
  );
}

/** A member sees only their own time, so a bar against the whole budget would mislead. */
function OwnHours({ minutes, budget }: { minutes: number; budget: number | null }) {
  return (
    <span className={styles.budget}>
      You have logged {formatMinutes(minutes)}.{budget === null ? null : ` The budget is ${formatMinutes(budget)}.`}
    </span>
  );
}
