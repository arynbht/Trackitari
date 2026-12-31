"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { formatMoney } from "@/domain/money";
import { formatDate, formatMinutes } from "@/domain/time";
import type { listEstimates } from "@/server/estimates";
import { Button } from "@/ui/button";
import { CopyLink } from "@/ui/copy-link";
import { Empty, Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { useAction } from "@/ui/use-action";
import { MoneyLinks } from "../money-links";
import { startProject } from "./actions";
import styles from "./estimates.module.css";

export type EstimateListRow = Omit<Awaited<ReturnType<typeof listEstimates>>[number], "sentAt"> & {
  /** The day it was sent, when that is known. */
  sentOn?: string | null;
};

const waitingFor = (estimates: EstimateListRow[]) => estimates.filter((estimate) => estimate.status === "sent");

/** The page's one sentence: what clients have been asked and haven't answered. */
export function headline(estimates: EstimateListRow[], currency: string): string {
  if (!estimates.length) return "No estimates yet.";
  const cents = waitingFor(estimates).reduce((sum, estimate) => sum + estimate.totalCents, 0);
  return cents ? `${formatMoney(cents, currency)} is waiting for a yes.` : "No estimate is waiting for an answer.";
}

const hrefOf = (id: string) => `/money/estimates/${id}` as Route;

/** Every estimate that waits for an answer, as wide as its share of the money. */
export function WaitingPicture({ estimates, currency }: { estimates: EstimateListRow[]; currency: string }) {
  const waiting = waitingFor(estimates);
  if (!waiting.length) return null;
  return (
    <ol className={styles.picture} aria-label="Waiting for a yes">
      {waiting.map((estimate) => (
        <li key={estimate.id} style={{ flexGrow: estimate.totalCents }}>
          <Link href={hrefOf(estimate.id)} style={{ background: `var(--${estimate.color})` }}>
            <span>{estimate.clientName}</span> <b>{formatMoney(estimate.totalCents, currency)}</b>
            <span className="visually-hidden">, {estimate.title}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

/** The dark field over the list. A client part, so it can work out the headline itself. */
export function EstimatesTop({ estimates, currency }: { estimates: EstimateListRow[]; currency: string }) {
  return (
    <PageTop here="/money" title={headline(estimates, currency)} action={<MoneyLinks here="/money/estimates" />}>
      <WaitingPicture estimates={estimates} currency={currency} />
    </PageTop>
  );
}

type StartProps = { id: string; clientId: string; title: string };

/** Makes the project an accepted estimate was for, and opens its client. */
export function StartProject({ id, clientId, title }: StartProps) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  return (
    <div className={styles.start}>
      <Button
        look="main"
        disabled={busy}
        aria-label={`Start the project ${title}`}
        onClick={() =>
          run(
            () => startProject(id),
            () => router.push(`/clients/${clientId}` as Route),
          )
        }
      >
        Start the project
      </Button>
      <Problem>{error}</Problem>
    </div>
  );
}

const canStart = ({ status, projectId }: EstimateListRow) => status === "accepted" && !projectId;

export function EstimateList({ estimates, currency }: { estimates: EstimateListRow[]; currency: string }) {
  const router = useRouter();
  const add = (
    <Button
      look={estimates.some(canStart) ? "second" : "main"}
      onClick={() => router.push("/money/estimates/new" as Route)}
    >
      New estimate
    </Button>
  );
  if (!estimates.length) {
    return (
      <section className={styles.list}>
        <Empty action={add}>Tell a client what a job will cost, and see whether they say yes.</Empty>
      </section>
    );
  }
  return (
    <section className={styles.list}>
      <div className={styles.listHead}>
        <h2>Estimates</h2>
        {add}
      </div>
      <ul>
        {estimates.map((estimate) => (
          <Row key={estimate.id} estimate={estimate} currency={currency} />
        ))}
      </ul>
    </section>
  );
}

function Row({ estimate, currency }: { estimate: EstimateListRow; currency: string }) {
  return (
    <li className={styles.item}>
      <Link href={hrefOf(estimate.id)} className={styles.row}>
        <i style={{ background: `var(--${estimate.color})` }} />
        <span className={styles.client}>{estimate.clientName}</span>
        <span className={styles.title}>{estimate.title}</span>
        <span className={styles.standing}>{standing(estimate)}</span>
        <b>{formatMoney(estimate.totalCents, currency)}</b>
      </Link>
      {canStart(estimate) ? (
        <StartProject id={estimate.id} clientId={estimate.clientId} title={estimate.title} />
      ) : null}
    </li>
  );
}

function standing({ status, sentOn, validUntil, projectId }: EstimateListRow): string {
  switch (status) {
    case "draft":
      return "Not sent yet";
    case "sent":
      return sentOn ? `Sent ${formatDate(sentOn)}, waiting` : "Sent, waiting";
    case "expired":
      return validUntil ? `Ran out ${formatDate(validUntil)}` : "Ran out";
    case "accepted":
      return projectId ? "Accepted, project started" : "Accepted";
    case "declined":
      return "Declined";
  }
}

/* One estimate, read: its headline, its lines in words, and the client's link. */

export function sentence(
  status: EstimateListRow["status"],
  total: string,
  client: string | undefined,
  validUntil: string | null,
): string {
  switch (status) {
    case "draft":
      return client ? `${total} for ${client}, not sent yet.` : `A new estimate, ${total} so far.`;
    case "sent":
      return `${total} is waiting for a yes from ${client}.`;
    case "expired":
      return validUntil
        ? `${total} for ${client} ran out ${formatDate(validUntil)}.`
        : `${total} for ${client} ran out.`;
    case "accepted":
      return `${client} said yes to ${total}.`;
    case "declined":
      return `${client} said no to ${total}.`;
  }
}

export function ClientLink({ url, name }: { url: string; name: string | undefined }) {
  const ref = useRef<HTMLDivElement>(null);
  // The button that was pressed is gone with the form, so the reader is brought here.
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} className={styles.link}>
      <h2>Send {name} this link</h2>
      <p>It isn&apos;t emailed for you. They can read the estimate and answer it there.</p>
      <CopyLink url={url} />
    </div>
  );
}

type WordsProps = {
  title: string;
  clientName: string | undefined;
  validUntil: string | null;
  lines: { description: string; minutes: number | null; rateCents: number | null; amountCents: number }[];
  currency: string;
};

/** A sent estimate, which can only be read. */
export function Words({ title, clientName, validUntil, lines, currency }: WordsProps) {
  return (
    <>
      <h2>{title}</h2>
      <p className={styles.quiet}>
        For {clientName}
        {validUntil ? `, good until ${formatDate(validUntil, "full")}` : ""}
      </p>
      <ul>
        {lines.map((line, index) => (
          <li key={index} className={styles.wordLine}>
            <span>{line.description}</span>
            <span className={styles.quiet}>
              {line.minutes === null
                ? ""
                : `${formatMinutes(line.minutes)} hours at ${formatMoney(line.rateCents ?? 0, currency)}`}
            </span>
            <b>{formatMoney(line.amountCents, currency)}</b>
          </li>
        ))}
      </ul>
    </>
  );
}
