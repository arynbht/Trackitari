import { formatMoney } from "@/domain/money";
import { formatMinutes } from "@/domain/time";
import type { Usual, YearFacts } from "@/data/client-year";
import type { ClientDetails } from "@/data/projects";
import { Link } from "@/ui/link";
import { Facts, Section } from "./section";
import { ChangeClient } from "./client-buttons";

type YearProps = { year: YearFacts; clientId: string; currency: string };

export function ThisYear({ year, clientId, currency }: YearProps) {
  const say = (cents: number) => formatMoney(cents, currency);
  return (
    <Section
      title="This year"
      action={<Link href={`/reports/client?client=${clientId}&period=this-year`}>Report to send</Link>}
    >
      <Facts
        facts={[
          ["Worked", formatMinutes(year.minutes)],
          ["Earned", say(year.earnedCents)],
        ]}
      />
    </Section>
  );
}

type TermsProps = { client: ClientDetails; usual: Usual; currency: string };

/** What was agreed with this client, or what you usually do when nothing was. */
export function WhatYouAgreed({ client, usual, currency }: TermsProps) {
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
        ]}
      />
    </Section>
  );
}
