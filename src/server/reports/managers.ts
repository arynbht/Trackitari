import "server-only";
import { Refusal } from "../action";
import type { Member } from "../member";

export const MANAGERS_ONLY = "Only owners and managers can see this report.";

/** The database hides money from a member too. This says so in words, before a report comes out empty. */
export function refuseMember(member: Member): void {
  if (!member.canManage) throw new Refusal(MANAGERS_ONLY);
}
