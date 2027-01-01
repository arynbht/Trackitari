import { z } from "zod";
import { spanFrom, type Span } from "@/domain/span";

export const GROUPINGS = ["client", "project", "month"] as const;
export type Grouping = (typeof GROUPINGS)[number];

export type EarnedRow = {
  key: string;
  name: string;
  /** Whose project it is. Empty unless the rows are projects. */
  detail: string;
  /** Null for a month, and for the person's own costs, which are no client's. */
  color: string | null;
  href: string | null;
  minutes: number;
  billableMinutes: number;
  earnedCents: number;
  /** The part of it that is for expenses the client pays back. */
  backCents: number;
  billedCents: number;
  paidCents: number;
  spentCents: number;
};

export type EarnedAsked = Span & { by: Grouping };

export function earnedAsked(params: unknown, today: string): EarnedAsked {
  const { by } = z.object({ by: z.enum(GROUPINGS).catch("client") }).parse(params);
  return { by, ...spanFrom(params, today) };
}

/** What a row is called at the top of its column. */
export const NAMED: Record<Grouping, string> = { client: "Client", project: "Project", month: "Month" };
