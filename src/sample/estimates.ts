import type { Tx } from "@/data/db";
import { answerEstimate, issueEstimate, noteEstimateEmailed, saveEstimate, type EstimateInput } from "@/data/estimates";
import { meOf } from "@/data/me";
import { instantAt } from "@/domain/time";

type Keys = "marsh" | "calloway" | "fernwood";
type Made = Pick<EstimateInput, "title" | "validUntil" | "note" | "lines"> & {
  to: Keys;
  on: string;
  /** What became of it. A draft has nothing yet. */
  then: "draft" | "waiting" | "accepted";
};

const MADE: Made[] = [
  {
    to: "calloway",
    on: "2026-11-23",
    then: "accepted",
    title: "New website",
    validUntil: "2026-12-23",
    note: "",
    lines: [{ description: "Design and build of five pages", minutes: 25 * 60, rateCents: 11_000 }],
  },
  {
    to: "marsh",
    on: "2026-12-04",
    then: "waiting",
    title: "Cake orders on the phone",
    validUntil: "2027-01-08",
    note: "Two rounds of changes are included.",
    lines: [
      { description: "Order form that works on a phone", minutes: 14 * 60, rateCents: 9400 },
      { description: "Photos of each cake", amountCents: 35_000 },
      { description: "Spanish version", optional: true, amountCents: 40_000, toAmountCents: 60_000 },
    ],
  },
  {
    to: "fernwood",
    on: "2026-12-08",
    then: "draft",
    title: "Sign up for school trips",
    validUntil: null,
    note: "",
    lines: [
      {
        description: "Form for parents, with a list for the office",
        minutes: 18 * 60,
        toMinutes: 24 * 60,
        rateCents: 10_500,
      },
    ],
  },
];

export async function fillEstimates(tx: Tx, client: (key: Keys) => string): Promise<void> {
  const me = await meOf(tx);
  for (const { to, on, then, ...details } of MADE) {
    const at = instantAt(on, 660, me.timezone);
    const id = await saveEstimate(tx, me, { id: null, clientId: client(to), ...details }, at);
    if (then === "draft") continue;
    await issueEstimate(tx, me, id, at);
    await noteEstimateEmailed(tx, id, at);
    if (then === "accepted") await answerEstimate(tx, id, "accepted", at);
  }
}
