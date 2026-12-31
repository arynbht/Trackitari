/** The automations a person can choose from: what is watched, its one number, and what may be done. */

import { formatMoney } from "./money";

export const RULES = {
  "invoice.overdue": { field: "days_late", actions: ["email_reminder", "notify_me"] },
  "project.budget": { field: "percent_used", actions: ["notify_me"] },
  "client.unbilled": { field: "cents", actions: ["draft_invoice", "notify_me"] },
  "timer.running": { field: "hours", actions: ["notify_me"] },
} as const;

export type Trigger = keyof typeof RULES;
type Action = (typeof RULES)[Trigger]["actions"][number];

/** An automation's rule as it is stored, before anyone has checked it. */
export type StoredRule = { trigger: string; conditions: unknown; action: string };

type Rule = { trigger: Trigger; action: Action; atLeast: number };

const isTrigger = (trigger: string): trigger is Trigger => Object.hasOwn(RULES, trigger);

/** The one number of a condition on `field`, when it is a whole number of one or more. */
function numberOf(conditions: unknown, field: string): number | null {
  if (!Array.isArray(conditions) || conditions.length !== 1) return null;
  const condition = conditions[0] as { field?: unknown; is?: unknown; value?: unknown } | null;
  if (condition?.field !== field || condition.is !== "at_least") return null;
  const { value } = condition;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : null;
}

/** The rule, or null when its trigger, number or action isn't in `RULES`. */
export function ruleOf({ trigger, conditions, action }: StoredRule): Rule | null {
  if (!isTrigger(trigger)) return null;
  const { field, actions } = RULES[trigger];
  const allowed = (actions as readonly string[]).includes(action);
  const atLeast = numberOf(conditions, field);
  return allowed && atLeast !== null ? { trigger, action: action as Action, atLeast } : null;
}

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

const WHEN: Record<Trigger, (atLeast: number, currency: string) => string> = {
  "invoice.overdue": (days) => `an invoice is ${count(days, "day")} late`,
  "project.budget": (percent) => `a project has used ${percent}% of its budget`,
  "client.unbilled": (cents, currency) => `a client has ${formatMoney(cents, currency)} or more not yet billed`,
  "timer.running": (hours) => `a timer has run for ${count(hours, "hour")}`,
};

export const THEN: Record<Action, string> = {
  email_reminder: "email the client a reminder",
  notify_me: "tell me",
  draft_invoice: "draft their invoice",
};

export function sayRule(automation: StoredRule, currency: string): string {
  const rule = ruleOf(automation);
  if (!rule) throw new Error(`Not a rule: ${automation.trigger} with ${automation.action}`);
  return `When ${WHEN[rule.trigger](rule.atLeast, currency)}, ${THEN[rule.action]}.`;
}
