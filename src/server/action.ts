import "server-only";
import { refresh } from "next/cache";
import type { z } from "zod";
import { asUser, type Db } from "@/db/client";
import { requireMember, type Member } from "./member";
import { logFailure } from "./log";

export type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

/** An error whose message is meant for the person: what is wrong and what to do. */
export class Refusal extends Error {}

const ALREADY: Record<string, string> = {
  one_running_timer: "A timer is already running. Stop it first.",
  an_hour_is_billed_once: "Some of this time is already on an invoice.",
};

/** Postgres errors the schema raises on purpose, in words a person can act on. */
export function messageFrom(error: unknown): string | null {
  if (error instanceof Refusal) return error.message;
  const cause = (error as { cause?: unknown }).cause ?? error;
  const { code, message = "", constraint, constraint_name } = cause as Record<string, string | undefined>;
  switch (code) {
    case "P0001":
      return message;
    case "42501":
      return /row-level security|permission denied/.test(message) ? "You don't have access to do that." : message;
    case "23505":
      return ALREADY[constraint ?? constraint_name ?? ""] ?? "That already exists.";
    default:
      return null;
  }
}

/**
 * Wraps a change someone makes: checks who they are and what they sent, runs it as them in one
 * transaction, then shows the page again with the new facts.
 */
export function memberAction<S extends z.ZodType, T>(
  input: S,
  work: (tx: Db, member: Member, data: z.infer<S>) => Promise<T>,
): (raw: z.input<S>) => Promise<Result<T>> {
  return async (raw) => {
    const member = await requireMember();
    const parsed = input.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Something in that form isn't right." };
    }
    try {
      const data = await asUser(member.userId, (tx) => work(tx, member, parsed.data));
      refresh();
      return { ok: true, data };
    } catch (error) {
      const message = messageFrom(error);
      if (!message) {
        logFailure("Action failed", error);
        return { ok: false, error: "That didn't save. Nothing was changed. Try again." };
      }
      return { ok: false, error: message };
    }
  };
}
