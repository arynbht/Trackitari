import { and, asc, eq, getViewSelectedFields, isNotNull } from "drizzle-orm";
import { estimateState } from "@/domain/estimate-state";
import { localDate } from "@/domain/time";
import type { ZipFile } from "@/domain/zip";
import type { Tx } from "../db";
import type { Me } from "../me";
import { clients, estimateAgreed, estimateLines, estimates, estimateTotals, projects } from "../schema";
import { dayIn, hours, money, percent, sheet, word, yesNo } from "./sheet";

const numberOf = ({ number }: { number: number | null }) => (number === null ? "Draft" : String(number));

export async function estimateSheets(tx: Tx, { timezone }: Me, now: Date): Promise<ZipFile[]> {
  const today = localDate(now, timezone);
  const newer = await tx
    .select({ of: estimates.versionOf })
    .from(estimates)
    .where(and(isNotNull(estimates.versionOf), isNotNull(estimates.issuedAt)));
  const replaced = new Set(newer.map((one) => one.of));
  const rows = await tx
    .select({
      estimate: estimates,
      client: clients.name,
      project: projects.name,
      totals: getViewSelectedFields(estimateTotals),
    })
    .from(estimates)
    .innerJoin(clients, eq(clients.id, estimates.clientId))
    .innerJoin(estimateTotals, eq(estimateTotals.estimateId, estimates.id))
    .leftJoin(projects, eq(projects.id, estimates.projectId))
    .orderBy(asc(estimates.number), asc(estimates.createdAt));
  const lines = await tx
    .select({ line: estimateLines, number: estimates.number, title: estimates.title, agreed: estimateAgreed })
    .from(estimateLines)
    .innerJoin(estimates, eq(estimates.id, estimateLines.estimateId))
    .leftJoin(estimateAgreed, eq(estimateAgreed.lineId, estimateLines.id))
    .orderBy(asc(estimates.number), asc(estimates.createdAt), asc(estimateLines.position));
  return [
    sheet(
      "Estimates",
      [
        ["Estimate", ({ estimate }) => numberOf(estimate)],
        ["Title", ({ estimate }) => estimate.title],
        ["Client", ({ client }) => client],
        ["State", ({ estimate }) => word(estimateState({ ...estimate, replaced: replaced.has(estimate.id) }, today))],
        ["Date", ({ estimate }) => estimate.issueDate ?? ""],
        ["Good until", ({ estimate }) => estimate.validUntil ?? ""],
        ["Answered", ({ estimate }) => dayIn(timezone)(estimate.answeredAt)],
        ["Currency", ({ estimate }) => estimate.currency],
        ["Tax percent", ({ estimate }) => percent(estimate.taxBasisPoints)],
        ["Total", ({ totals }) => money(totals.totalCents)],
        ["Total at most", ({ totals }) => money(totals.totalToCents)],
        ["Agreed total", ({ totals }) => money(totals.agreedTotalCents)],
        ["Project", ({ project }) => project ?? ""],
        ["Note", ({ estimate }) => estimate.note],
      ],
      rows,
    ),
    sheet(
      "Estimate lines",
      [
        ["Estimate", numberOf],
        ["Title", ({ title }) => title],
        ["Description", ({ line }) => line.description],
        ["Optional", ({ line }) => yesNo(line.optional)],
        ["Hours", ({ line }) => hours(line.minutes)],
        ["Hours at most", ({ line }) => hours(line.toMinutes)],
        ["Rate", ({ line }) => money(line.rateCents)],
        ["Amount", ({ line }) => money(line.amountCents)],
        ["Amount at most", ({ line }) => money(line.toAmountCents)],
        ["Agreed hours", ({ agreed }) => hours(agreed?.minutes ?? null)],
        ["Agreed amount", ({ agreed }) => money(agreed?.amountCents ?? null)],
      ],
      lines,
    ),
  ];
}
