import "server-only";
import type { Db } from "@/db/client";
import { hourlyAmount } from "@/domain/money";
import { shareOf, sumOf, type Row, type Sheet } from "@/domain/sheet";
import { saySpan, type Span } from "@/domain/span";
import { formatMinutes } from "@/domain/time";
import type { Member } from "../member";
import { termsOf } from "../people";
import { earnings, type Earning } from "./earnings";

/** A stretch of the picture for one person or project, made of blocks as wide as their hours. */
export type Slot = { id: string; name: string; detail: string; blocks: Block[] };

/** `hourCents` is how tall the block stands. Null stands as tall as the rest, when there is no money to show. */
type Block = { id: string; name: string; color: string; minutes: number; hourCents: number | null };

const add = (rows: Earning[], what: "minutes" | "billableMinutes" | "earnedCents") =>
  rows.reduce((sum, row) => sum + row[what], 0);

const groupBy = (rows: Earning[], key: "personId" | "clientId") => [...Map.groupBy(rows, (row) => row[key])];

/** Everyone's hours in a chosen time and, for whoever runs the workspace, what they earned and cost. */
export async function peopleReport(tx: Db, member: Member, span: Span) {
  const work = await earnings(tx, member, span);
  const terms = await termsOf(tx, member);
  const people = groupBy(work, "personId").sort(
    ([, a], [, b]) => add(b, "minutes") - add(a, "minutes") || add(b, "earnedCents") - add(a, "earnedCents"),
  );
  const nameOf = (rows: Earning[]) => rows[0]?.personName ?? "";
  const rows = people.map(([id, mine]): Row => {
    const [minutes, billable] = [add(mine, "minutes"), add(mine, "billableMinutes")];
    const pay = terms.get(id)?.payCents;
    const cost = typeof pay === "number" ? hourlyAmount(minutes, pay) : null;
    const money = member.canManage ? [add(mine, "earnedCents"), cost] : [];
    return { key: id, cells: [nameOf(mine), minutes, billable, shareOf(billable, minutes), ...money] };
  });
  const [minutes, billable] = [add(work, "minutes"), add(work, "billableMinutes")];
  const unpaid = people.filter(([, mine]) => add(mine, "minutes")).filter(([id]) => terms.get(id)?.payCents == null);
  const sheet: Sheet = {
    title: `${member.canManage ? "Hours, earned and cost" : "Your hours"} ${saySpan(span)}`,
    about: member.canManage ? managersNotes(unpaid.map(([, mine]) => nameOf(mine))) : [],
    days: [span.from, span.to],
    currency: member.currency,
    groups: [],
    columns: [
      { name: "Person", kind: "text" },
      { name: "Hours", kind: "hours" },
      { name: "Billable", kind: "hours" },
      { name: "Billable share", kind: "share" },
      ...(member.canManage ? ["Earned", "Cost"].map((name) => ({ name, kind: "money" as const })) : []),
    ],
    sections: [{ group: [], rows }],
    total: member.canManage
      ? ["Everyone", minutes, billable, shareOf(billable, minutes), add(work, "earnedCents"), sumOf(rows, 5)]
      : undefined,
  };
  return { title: say(minutes, billable, people.length, member, span), sheet, slots: people.flatMap(slotOf(member)) };
}

const managersNotes = (unpaid: string[]) => [
  "A fixed price is shared between the people who worked on it, by their hours, on the day it is invoiced. A credit comes off the work it was for.",
  `Cost is hours times what the person is paid for one today.${
    unpaid.length ? ` Nobody has set the pay of ${unpaid.join(" or ")}, so their cost is blank.` : ""
  }`,
];

const slotOf =
  (member: Member) =>
  ([id, mine]: [string, Earning[]]): Slot[] => {
    const blocks = groupBy(mine, "clientId")
      .map(([clientId, rows]) => {
        const minutes = add(rows, "minutes");
        const hourCents = member.canManage && minutes ? Math.round((add(rows, "earnedCents") * 60) / minutes) : null;
        const { clientName: name = "", color = "" } = rows[0] ?? {};
        return { id: clientId, name, color, minutes, hourCents };
      })
      .filter((block) => block.minutes);
    if (!blocks.length) return [];
    return [{ id, name: mine[0]?.personName ?? "", detail: formatMinutes(add(mine, "minutes")), blocks }];
  };

function say(minutes: number, billable: number, people: number, member: Member, span: Span): string {
  const when = saySpan(span);
  if (!minutes) return `No time logged ${when}.`;
  const share = shareOf(billable, minutes);
  if (!member.canManage) return `You logged ${formatMinutes(minutes)} ${when}, ${share}% of it billable.`;
  const who = people === 1 ? "one person" : `${people} people`;
  return `${formatMinutes(minutes)} from ${who} ${when}, ${share}% of it billable.`;
}
