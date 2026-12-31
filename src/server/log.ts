import "server-only";

/**
 * Writes down what went wrong and where. Never the error itself: a failed query carries its values, such
 * as a client's email or the secret address of a calendar.
 */
export function logFailure(what: string, error: unknown): void {
  const { message, cause, stack } = error instanceof Error ? error : new Error("Something that is not an error");
  const why = cause ? `code ${(cause as { code?: string }).code ?? "unknown"}` : message;
  const where = stack?.split("\n").filter((line) => line.startsWith("    at "));
  console.error(`${what}: ${why}`, where?.slice(0, 5));
}
