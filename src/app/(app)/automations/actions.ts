"use server";

import { z } from "zod";
import { RULES, ruleOf, sayRule } from "@/domain/rules";
import { memberAction } from "@/server/action";
import { preview } from "@/server/automation-record";
import * as automations from "@/server/automations";
import { now } from "@/server/clock";

const id = z.uuid();

const terms = z.object({
  id: id.nullable(),
  trigger: z.enum(["invoice.overdue", "project.budget", "client.unbilled", "timer.running"]),
  action: z.string(),
  atLeast: z.number(),
  dailyLimit: z.number(),
});

function asStored({ trigger, action, atLeast }: z.infer<typeof terms>) {
  return { trigger, action, conditions: [{ field: RULES[trigger].field, is: "at_least", value: atLeast }] };
}

export const tryAutomation = memberAction(terms, (tx, member, input) =>
  preview(tx, member, { ...asStored(input), id: input.id, dailyLimit: input.dailyLimit }, now()),
);

export const saveAutomation = memberAction(terms.extend({ switchOn: z.boolean() }), async (tx, member, input) => {
  const rule = asStored(input);
  // Saving refuses a rule that isn't offered, which has no sentence to be named by.
  const name = ruleOf(rule) ? sayRule(rule, member.currency) : "";
  const { id, dailyLimit, switchOn } = input;
  const saved = await automations.saveAutomation(tx, member, { ...rule, id, name, dailyLimit });
  if (switchOn) await automations.setEnabled(tx, member, saved, true);
});

export const setAutomation = memberAction(z.object({ id, enabled: z.boolean() }), (tx, member, input) =>
  automations.setEnabled(tx, member, input.id, input.enabled),
);

export const deleteAutomation = memberAction(id, (tx, member, automationId) =>
  automations.removeAutomation(tx, member, automationId, now()),
);

export const switchAllOff = memberAction(z.undefined(), (tx, member) => automations.switchAllOff(tx, member));
