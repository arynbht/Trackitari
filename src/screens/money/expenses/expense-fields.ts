import type { ExpenseRow } from "@/data/expenses";
import {
  distanceAmount,
  formatDistanceRate,
  parseDistance,
  parseDistanceRate,
  type DistanceUnit,
} from "@/domain/drive";
import type { Category } from "@/domain/expense";
import { formatMoney, parseMoney } from "@/domain/money";
import type { QuickAddProject } from "@/domain/quick-add";
import { typedAmount } from "../../clients/project-dialog";
import type { TypedExpense } from "./expenses-actions";

export type Choices = {
  today: string;
  currency: string;
  driving: { unit: DistanceUnit; rate: number | null };
  clients: { id: string; name: string }[];
  projects: QuickAddProject[];
};

export type Who = { value: string; clientId: string; projectId: string | null; clientName: string; label: string };

/** A client, or a client and a project of theirs, as one choice. */
function whoIs(client: { id: string; name: string }, project?: { id: string; name: string } | null): Who {
  return {
    value: project?.id ?? client.id,
    clientId: client.id,
    projectId: project?.id ?? null,
    clientName: client.name,
    label: project ? `${client.name}, ${project.name}` : client.name,
  };
}

/** An expense stays with its client and project after they are archived, so those are offered too. */
export function everyone({ clients, projects }: Choices, expense?: ExpenseRow): Who[] {
  const all = clients.flatMap((client) => [
    whoIs(client),
    ...projects.filter(({ clientId }) => clientId === client.id).map((project) => whoIs(client, project)),
  ]);
  const own = expense?.client ? whoIs(expense.client, expense.project) : null;
  return own && !all.some(({ value }) => value === own.value) ? [...all, own] : all;
}

export type Fields = {
  isDrive: boolean;
  day: string;
  amount: string;
  distance: string;
  rate: string;
  unit: DistanceUnit;
  description: string;
  /** Empty until it is chosen, and then a drive counts as driving. */
  category: Category | "";
  who: string;
  billable: boolean;
  markup: string;
};

export const blank = ({ today, driving }: Choices): Fields => ({
  isDrive: false,
  day: today,
  amount: "",
  distance: "",
  rate: "",
  unit: driving.unit,
  description: "",
  category: "",
  who: "",
  billable: true,
  markup: "",
});

export const fieldsOf = (expense: ExpenseRow, choices: Choices): Fields => ({
  ...blank(choices),
  ...(expense.drive
    ? { isDrive: true, distance: String(expense.drive.tenths / 10) }
    : { amount: typedAmount(expense.amountCents) }),
  day: expense.day,
  description: expense.description,
  category: expense.category,
  who: expense.project?.id ?? expense.client?.id ?? "",
  billable: expense.billable || !expense.client,
  markup: expense.markupBasisPoints ? String(expense.markupBasisPoints / 100) : "",
});

export type Terms = {
  unit: DistanceUnit;
  rate: number | null;
  /** Typed here, because Settings has none. */ asked: boolean;
};

/** What a drive is priced at: what this one had, what is in Settings, or what is being typed. */
export function termsOf(fields: Fields, { driving }: Choices, expense?: ExpenseRow): Terms {
  if (expense?.drive) return { ...expense.drive, asked: false };
  if (driving.rate) return { ...driving, asked: false };
  return { unit: fields.unit, rate: parseDistanceRate(fields.rate), asked: true };
}

/** What it comes to as it is typed, or null while there isn't enough to say so. */
export function costsOf(fields: Fields, { rate }: Terms): number | null {
  if (!fields.isDrive) return parseMoney(fields.amount);
  const distance = parseDistance(fields.distance);
  return distance && rate ? distanceAmount(distance, rate) : null;
}

/** Nobody pays back a cost of the person's own, and nothing goes on top of what isn't paid back. */
function paidBackBy(who: Who | undefined, { billable, markup }: Fields) {
  if (!who) return { clientId: null, projectId: null, billable: false, markup: "" };
  const { clientId, projectId } = who;
  return { clientId, projectId, billable, markup: billable ? markup : "" };
}

/** A drive counts as driving until the person says otherwise. */
export const categoryOf = ({ category, isDrive }: Fields): Category => category || (isDrive ? "driving" : "other");

/** What was typed, as it is sent to be read and saved. */
export const typedExpense = (fields: Fields, terms: Terms, who?: Who): Omit<TypedExpense, "id"> => ({
  day: fields.day,
  description: fields.description,
  category: categoryOf(fields),
  cost: fields.isDrive
    ? { kind: "drive", distance: fields.distance, terms: terms.asked ? fields : null }
    : { kind: "spent", amount: fields.amount },
  ...paidBackBy(who, fields),
});

/** "$16.80 at $0.70 a mile", as soon as there is enough to say so. */
export function worth(costs: number | null, { rate, unit }: Terms, currency: string): string | null {
  if (!rate) return null;
  const each = formatDistanceRate(rate, unit, currency);
  return costs ? `${formatMoney(costs, currency)} at ${each}` : `At ${each}`;
}
