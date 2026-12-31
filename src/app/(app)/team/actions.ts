"use server";

import { z } from "zod";
import { memberAction } from "@/server/action";
import { env } from "@/server/env";
import { saveTerms, termsForm } from "@/server/people";
import * as team from "@/server/team";

const role = z.enum(["owner", "manager", "member"], "Choose a role.");
const userId = z.uuid();
const week = z.object({ userId, monday: z.iso.date() });

const newInvite = z.object({
  email: z.string().trim().max(254, "That email address is too long.").pipe(z.email("Enter their email address.")),
  role,
});

export const createInvite = memberAction(
  newInvite,
  async (tx, member, { email, role }) => `${env.appUrl}/join/${await team.invite(tx, member, email, role)}`,
);

export const endInvite = memberAction(z.object({ id: z.uuid() }), (tx, member, { id }) =>
  team.cancelInvite(tx, member, id),
);

export const setRole = memberAction(z.object({ userId, role }), (tx, member, input) =>
  team.changeRole(tx, member, input.userId, input.role),
);

export const remove = memberAction(z.object({ userId }), (tx, member, input) =>
  team.removeMember(tx, member, input.userId),
);

export const approve = memberAction(week, (tx, member, { userId, monday }) =>
  team.approveWeek(tx, member, userId, monday),
);

export const reopen = memberAction(week, (tx, member, { userId, monday }) =>
  team.reopenWeek(tx, member, userId, monday),
);

export const setTerms = memberAction(termsForm, (tx, member, { userId, terms }) =>
  saveTerms(tx, member, userId, terms),
);
