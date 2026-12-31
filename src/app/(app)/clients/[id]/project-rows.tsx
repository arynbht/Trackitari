"use client";

import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { budgetWarning, standingOf, type ProjectWork } from "@/domain/budget";
import { formatMoney } from "@/domain/money";
import { formatMinutes } from "@/domain/time";
import type { ProjectSummary } from "@/server/projects";
import { Button } from "@/ui/button";
import { Empty } from "@/ui/notice";
import parts from "../_parts/parts.module.css";
import { Section } from "../_parts/section";
import { ProjectDialog } from "../project-dialog";
import styles from "./client.module.css";

export type ProjectLine = { project: ProjectSummary; work: ProjectWork };

type Props = { clientId: string; projects: ProjectLine[]; currency: string; canManage: boolean };

/** How many archived projects stay in sight. More than that wait until they are asked for. */
const FEW = 2;

export function ProjectRows({ clientId, projects, currency, canManage }: Props) {
  const [adding, setAdding] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const archived = projects.filter(({ project }) => project.archived).length;
  const shown = projects.filter(({ project }) => !project.archived || archived <= FEW || showAll);
  const add = (label: string, look: "main" | "text") =>
    canManage ? (
      <Button look={look} onClick={() => setAdding(true)}>
        {label}
      </Button>
    ) : null;

  return (
    <Section title="Projects" action={projects.length ? add("Add a project", "text") : null}>
      {projects.length ? (
        <ul>
          {shown.map((line) => (
            <ProjectRow key={line.project.id} {...line} currency={currency} canManage={canManage} />
          ))}
        </ul>
      ) : (
        <Empty action={add("Add your first project", "main")}>
          {canManage
            ? "Time is logged against a project, so add one."
            : "An owner or a manager adds projects. None are here yet."}
        </Empty>
      )}
      {archived > FEW ? (
        <Button look="text" className={parts.more} onClick={() => setShowAll(!showAll)}>
          {showAll ? "Hide archived projects" : `Show ${archived} archived projects`}
        </Button>
      ) : null}
      <ProjectDialog open={adding} onClose={() => setAdding(false)} client={clientId} />
    </Section>
  );
}

type RowProps = ProjectLine & { currency: string; canManage: boolean };

function ProjectRow({ project, work, currency, canManage }: RowProps) {
  const facts = [project.code, canManage ? bills(project, work, currency) : "", project.archived ? "archived" : ""];
  const name = (
    <div className={styles.who}>
      <Link href={`/projects/${project.id}` as Route}>{project.name}</Link>
      <small>{sentence(facts.filter(Boolean).join(", "))}</small>
    </div>
  );
  if (!canManage) {
    return (
      <li className={`${styles.project} ${styles.own}`}>
        {name}
        <div className={styles.right}>
          <b>{formatMinutes(work.allMinutes)}</b>
          <small>logged by you</small>
        </div>
      </li>
    );
  }
  const { amount, of } = usedOf(work, currency);
  return (
    <li className={styles.project}>
      {name}
      <div className={styles.middle}>
        <Middle work={work} currency={currency} />
      </div>
      <div className={styles.right}>
        <b>{amount}</b>
        <small>{of}</small>
      </div>
      <div className={`${styles.right} ${styles.money}`}>
        <b>{formatMoney(project.unbilledCents ?? 0, currency)}</b>
        <small>not billed</small>
      </div>
    </li>
  );
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** How it bills, in a few words. */
function bills(
  { billable, fixedCents, budgetEvery }: ProjectSummary,
  { budget, rateCents }: ProjectWork,
  currency: string,
) {
  if (fixedCents !== null) return "fixed price";
  const rate = billable ? (rateCents ? `${formatMoney(rateCents, currency)} an hour` : "no rate yet") : "not billable";
  return budget.kind !== "none" && budgetEvery === "month" ? `${rate}, repeats monthly` : rate;
}

function usedOf(work: ProjectWork, currency: string): { amount: string; of: string } {
  const { budget, finished, minutes, allMinutes } = work;
  if (finished) return { amount: formatMinutes(allMinutes), of: "worked" };
  if (budget.kind === "price") return { amount: formatMoney(budget.cents, currency), of: "agreed" };
  const standing = standingOf(work, currency);
  if (!standing) return { amount: formatMinutes(minutes), of: "logged" };
  const { limit, left, say, when } = standing;
  return { amount: say(limit - left), of: `of ${say(limit)} ${when ? "a month" : "agreed"}` };
}

/** The budget as a bar, or what there is to say when there is none to fill. */
function Middle({ work, currency }: { work: ProjectWork; currency: string }) {
  const { budget, finished, minutes } = work;
  const standing = standingOf(work, currency);
  if (budget.kind === "price" && !finished) {
    return (
      <span className={styles.words}>{minutes ? `${formatMinutes(minutes)} put in so far` : "Not started yet"}</span>
    );
  }
  if (!standing) return null;
  const { left, limit, say } = standing;
  if (finished) {
    if ("every" in budget && budget.every === "month") return null;
    const under = `Came in under its ${say(limit)}`;
    return <span className={styles.words}>{left < 0 ? `Went ${say(-left)} over its ${say(limit)}` : under}</span>;
  }
  const warning = budgetWarning(work, currency);
  const used = Math.min(100, ((limit - left) / limit) * 100);
  return (
    <>
      <div className={styles.meter} data-bar data-over={left < 0 || undefined} aria-hidden="true">
        <i style={{ width: `${used}%` }} />
      </div>
      {warning ? <small className={styles.late}>{sentence(warning.slice(work.name.length + 4, -1))}</small> : null}
    </>
  );
}
