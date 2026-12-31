import type { Budget } from "@/domain/budget";
import { formatMoney } from "@/domain/money";
import { formatDate, formatMinutes } from "@/domain/time";
import type { ProjectMoney, Terms } from "@/data/project-page";
import type { ProjectSummary } from "@/data/projects";
import { Facts, Section, type Fact } from "../clients/section";

type MoneyProps = { money: ProjectMoney; project: ProjectSummary; currency: string };

export function Money({ money, project, currency }: MoneyProps) {
  const { earnedCents, openCents } = money;
  const say = (cents: number) => formatMoney(cents, currency);
  return (
    <Section title="Money">
      <Facts
        facts={[
          project.fixedCents ? ["Price", say(project.fixedCents)] : null,
          project.fixedCents ? null : ["Earned", say(earnedCents)],
          ["Not billed yet", say(openCents)],
        ]}
      />
    </Section>
  );
}

type AgreedProps = {
  project: ProjectSummary;
  budget: Budget;
  terms: Terms;
  currency: string;
};

/** What was agreed, and when it began. */
export function Agreed({ project, budget, terms, currency }: AgreedProps) {
  const say = (cents: number) => formatMoney(cents, currency);
  const began = project.startsOn ?? terms.firstDay;
  const facts: Fact[] = [
    howItBills(project, budget, say),
    project.billable ? ["Rate", terms.rateCents ? `${say(terms.rateCents)} an hour` : "Not set"] : null,
    began ? ["Started", formatDate(began, "full")] : null,
  ];
  return (
    <Section title="How it bills">
      <Facts facts={facts} />
    </Section>
  );
}

const period = (budget: Budget) => ("every" in budget && budget.every === "month" ? " a month" : "");

function howItBills({ billable }: ProjectSummary, budget: Budget, say: (cents: number) => string): Fact {
  if (budget.kind === "price") return ["A fixed price", say(budget.cents)];
  const how = billable ? "By the hour" : "Not billed";
  if (budget.kind === "none") return [how, "No budget"];
  const amount = budget.kind === "hours" ? formatMinutes(budget.minutes) : say(budget.cents);
  return [`${how}, up to`, `${amount}${period(budget)}`];
}
