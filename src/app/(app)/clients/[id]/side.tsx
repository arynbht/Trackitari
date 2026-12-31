import { formatMoney } from "@/domain/money";
import { formatMinutes } from "@/domain/time";
import type { RepeatingBill, Usual, YearFacts } from "@/server/client-year";
import type { ClientDetails } from "@/server/projects";
import { Facts, Section, type Fact } from "../_parts/section";
import { ChangeClient } from "./client-buttons";

const days = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

export function ThisYear({ year, currency }: { year: YearFacts; currency: string }) {
  const say = (cents: number) => formatMoney(cents, currency);
  return (
    <Section title="This year">
      <Facts
        facts={[
          ["Worked", formatMinutes(year.minutes)],
          ["Earned", say(year.earnedCents)],
          year.spentCents ? ["Spent for them", say(year.spentCents)] : null,
          ["Paid", say(year.paidCents)],
          ["Sent, not paid yet", say(year.owedCents)],
          year.paysInDays === null ? null : ["Usually pays in", days(year.paysInDays)],
        ]}
      />
    </Section>
  );
}

type TermsProps = { client: ClientDetails; usual: Usual; repeating: RepeatingBill[]; currency: string };

/** What was agreed with this client, or what the workspace does when nothing was. */
export function WhatYouAgreed({ client, usual, repeating, currency }: TermsProps) {
  const rate = client.rateCents ?? usual.rateCents;
  const step = client.roundMinutes ?? usual.roundMinutes ?? 1;
  return (
    <Section title="What you agreed" action={<ChangeClient client={client} look="text" />}>
      <Facts
        facts={[
          ["Usual rate", rate === null ? "Not set" : `${formatMoney(rate, currency)} an hour`],
          ["Days to pay", client.paymentTermsDays ?? usual.paymentTermsDays],
          ["Round time up to", step === 1 ? "Never rounded" : step === 60 ? "1 hour" : `${step} minutes`],
          ["Every entry needs a note", client.noteRequired ? "Yes" : "No"],
          ...repeating.map(({ description, amountCents, every }): Fact => [
            description,
            `${formatMoney(amountCents, currency)} a ${every}`,
          ]),
        ]}
      />
    </Section>
  );
}
