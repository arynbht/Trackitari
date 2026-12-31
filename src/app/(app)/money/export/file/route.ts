import { asUser } from "@/db/client";
import { accountingCsv, accountingRows, exportAsked } from "@/server/accounting";
import { requireMember } from "@/server/member";

const plain = (words: string, status: number) => new Response(words, { status });

/** Everything an accountant needs from the days in the address, as one file. */
export async function GET(request: Request): Promise<Response> {
  const member = await requireMember();
  if (!member.canManage) return plain("Only owners and managers can export the accounts.", 403);
  const period = exportAsked(Object.fromEntries(new URL(request.url).searchParams));
  if (!period) return plain("Choose a first and a last day, with the first one before the last.", 400);
  const rows = await asUser(member.userId, (tx) => accountingRows(tx, member, period));
  return new Response(accountingCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="accounts-${period.from}-to-${period.to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
