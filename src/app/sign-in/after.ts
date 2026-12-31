import "server-only";
import type { Route } from "next";
import { TOKEN } from "@/server/join";

/** The invite someone came with, or null. Nothing else from the address decides where they go. */
export const inviteFrom = (value: unknown): string | null =>
  typeof value === "string" && TOKEN.test(value) ? value : null;

export const afterSignIn = (invite: string | null) => (invite ? `/join/${invite}` : "/today") as Route;
