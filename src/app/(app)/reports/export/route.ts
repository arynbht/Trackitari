import { asUser } from "@/db/client";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { report, reportAsked, toCsv } from "@/server/reports";

/** The Reports page's rows for the same address, as a file for a spreadsheet. */
export async function GET(request: Request) {
  const member = await requireMember();
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const asked = reportAsked(params, localDate(now(), member.timezone));
  const rows = await asUser(member.userId, (tx) => report(tx, member, asked));
  const file = `report-${asked.from}-to-${asked.to}-by-${asked.by}.csv`;

  return new Response(toCsv(rows, { by: asked.by, currency: member.currency, canManage: member.canManage }), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "no-store",
    },
  });
}
