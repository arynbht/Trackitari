import { asUser } from "@/db/client";
import { readView } from "@/domain/log-view";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { logCsv } from "@/server/log-csv";
import { requireMember } from "@/server/member";
import { logChoices, logRows, onlyKnown } from "@/server/time-log";

/** Everything the time log shows for the same address, not only the part that is loaded, as a file. */
export async function GET(request: Request) {
  const member = await requireMember();
  const today = localDate(now(), member.timezone);
  const asked = readView(Object.fromEntries(new URL(request.url).searchParams), today, member.canManage);
  const rows = await asUser(member.userId, async (tx) =>
    logRows(tx, member, onlyKnown(asked, await logChoices(tx, member))),
  );
  return new Response(logCsv(rows, member), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="time-${today}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
