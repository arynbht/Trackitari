import type { Route } from "next";
import Link from "next/link";
import type { Budget } from "@/domain/budget";
import { formatMoney } from "@/domain/money";
import { formatDate, formatMinutes } from "@/domain/time";
import type { CostRow, ProjectMoney, Terms } from "@/server/project-page";
import type { ClientDetails, ProjectSummary } from "@/server/projects";
import type { PersonRate } from "@/server/rates";
import parts from "../../clients/_parts/parts.module.css";
import { Facts, Section, type Fact } from "../../clients/_parts/section";
import { DraftButton } from "../../money/draft-button";

type MoneyProps = { money: ProjectMoney; client: ClientDetails; project: ProjectSummary; currency: string };

export function Money({ money, client, project, currency }: MoneyProps) {
  const { earnedCents, spentCents, invoices, openCents, waitingCents, priceIsOpen } = money;
  const say = (cents: number) => formatMoney(cents, currency);
  const priced = project.fixedCents !== null;
  return (
    <Section
      title="Money"
      action={
        openCents ? (
          <DraftButton
            clientId={client.id}
            clientName={client.name}
            priceOf={priceIsOpen ? project.id : undefined}
            look="text"
          />
        ) : null
      }
    >
      <Facts
        facts={[
          project.fixedCents ? ["Price", say(project.fixedCents)] : null,
          priced && !earnedCents ? null : [priced ? "Earned by the hour" : "Earned", say(earnedCents)],
          spentCents ? ["Spent for them", say(spentCents)] : null,
          ...invoices.map(({ invoiceId, number, cents }): Fact => [
            number ? `On ${number}` : "On a draft",
            <Link key={invoiceId} href={`/money/${invoiceId}` as Route}>
              {say(cents)}
            </Link>,
          ]),
          waitingCents ? ["Waiting for approval", say(waitingCents)] : null,
          ["Not billed yet", say(openCents)],
        ]}
      />
    </Section>
  );
}

type AgreedProps = {
  project: ProjectSummary;
  budget: Budget;
  /** Null for a member, who isn't told what anything costs. */
  terms: Terms | null;
  rates: PersonRate[];
  currency: string;
};

/** What was agreed, and when it began. A member sees the hours and the day. */
export function Agreed({ project, budget, terms, rates, currency }: AgreedProps) {
  const say = (cents: number) => formatMoney(cents, currency);
  const began = project.startsOn ?? terms?.firstDay;
  const own = project.billable ? rates.filter((person) => person.rateCents !== null) : [];
  const facts: Fact[] = [
    terms ? howItBills(project, budget, say) : hoursAgreed(budget),
    terms && project.billable ? ["Rate", terms.rateCents ? `${say(terms.rateCents)} an hour` : "Not set"] : null,
    ...own.map((person): Fact => [`${person.name}'s rate`, `${say(person.rateCents ?? 0)} an hour`]),
    began ? ["Started", formatDate(began, "full")] : null,
    terms?.estimate
      ? [
          "Estimate",
          <Link key="estimate" href={"/money/estimates" as Route}>
            Accepted {formatDate(terms.estimate.acceptedOn)}
          </Link>,
        ]
      : null,
  ];
  return (
    <Section title={terms ? "How it bills" : "What was agreed"}>
      {facts.some(Boolean) ? <Facts facts={facts} /> : <p className={parts.none}>No budget or start day is set.</p>}
    </Section>
  );
}

const period = (budget: Budget) => ("every" in budget && budget.every === "month" ? " a month" : "");

const hoursAgreed = (budget: Budget): Fact =>
  budget.kind === "hours" ? ["Budget", `${formatMinutes(budget.minutes)}${period(budget)}`] : null;

function howItBills({ billable }: ProjectSummary, budget: Budget, say: (cents: number) => string): Fact {
  if (budget.kind === "price") return ["A fixed price", say(budget.cents)];
  const how = billable ? "By the hour" : "Not billed";
  if (budget.kind === "none") return [how, "No budget"];
  const amount = budget.kind === "hours" ? formatMinutes(budget.minutes) : say(budget.cents);
  return [`${how}, up to`, `${amount}${period(budget)}`];
}

export function Costs({ costs, projectId, currency }: { costs: CostRow[]; projectId: string; currency: string }) {
  return (
    <Section
      title="Costs"
      action={
        <Link href={`/money/expenses?new=expense&project=${projectId}` as Route} aria-label="Add a cost">
          Add
        </Link>
      }
    >
      {costs.length ? (
        <ul>
          {costs.map(({ id, description, day, cents, billable, receiptId }) => (
            <li key={id} className={parts.line}>
              <div>
                {description}
                <div className={parts.aside}>
                  {formatDate(day)}
                  {billable ? null : ", not billed to them"}
                </div>
              </div>
              {receiptId ? (
                <a href={`/files/${receiptId}`} download aria-label={`Receipt for ${description}`}>
                  Receipt
                </a>
              ) : null}
              <span>{formatMoney(cents, currency)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={parts.none}>Nothing spent on it yet.</p>
      )}
    </Section>
  );
}
