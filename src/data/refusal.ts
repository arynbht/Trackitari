export type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

/** An error whose message is meant for the person: what is wrong and what to do. */
export class Refusal extends Error {}

/**
 * What went wrong in words a person can act on, or null when there are none. Our own rules in the
 * migrations, and the app's own errors, are sentences that end in a full stop. SQLite's never do.
 */
export function messageFrom(error: unknown): string | null {
  if (error instanceof Refusal) return error.message;
  const cause = error instanceof Error && error.cause !== undefined ? error.cause : error;
  const said = cause instanceof Error ? cause.message : String(cause);
  if (said.includes("one_running_timer")) return "A timer is already running. Stop it first.";
  if (said.startsWith("UNIQUE constraint failed")) return "That already exists.";
  if (/disk is full/.test(said)) return "Your disk is full, so nothing was saved. Make some room and try again.";
  return said.endsWith(".") ? said : null;
}

/** Notes what went wrong for whoever looks into it. A failed query is left out: it quotes what was being saved. */
export function report(error: unknown): void {
  console.error(error instanceof Error && error.cause !== undefined ? error.cause : error);
}
