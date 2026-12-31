import type { AutomationRow, Chore } from "@/server/automation-record";

const VERBS: Record<AutomationRow["action"], [did: string, todo: string]> = {
  email_reminder: ["Emailed", "email"],
  draft_invoice: ["Drafted", "draft"],
  notify_me: ["Told", "tell"],
};

function whatOf({ action, kind, named }: Chore): string {
  if (!named) return `${action === "notify_me" ? "you " : ""}about something since deleted`;
  const { who, about } = named;
  if (action === "email_reminder") return `${who} about ${about}`;
  if (action === "draft_invoice") return `an invoice for ${who}`;
  // A timer's message goes to the person whose timer it is.
  if (kind === "timer") return `${who} about a timer on ${about}`;
  return `you about ${about ? `${about} for ${who}` : who}`;
}

/** One chore in words: as done, as done in short, and as something still to do. */
export function choreWords(chore: Chore): { did: string; brief: string; todo: string } {
  const [did, todo] = VERBS[chore.action as AutomationRow["action"]];
  const what = whatOf(chore);
  const short = chore.action === "email_reminder" && chore.named ? chore.named.who : what;
  return { did: `${did} ${what}`, brief: `${did} ${short}`, todo: `${todo} ${what}` };
}
