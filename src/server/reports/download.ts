import "server-only";
import type { Db } from "@/db/client";
import { sheetCsv, type Sheet } from "@/domain/sheet";
import { spanFrom } from "@/domain/span";
import { localDate, weekStart } from "@/domain/time";
import { Refusal } from "../action";
import { now } from "../clock";
import { dailySheet } from "../daily-reports";
import { sender } from "../invoices";
import type { Member } from "../member";
import { earnedSheet, report, reportAsked } from "../reports";
import { earlierWeeks, weeksSheet } from "../team-weeks";
import { agedReport } from "./aged";
import { capacityReport } from "./capacity";
import { clientAsked, clientReport, clientsToReport } from "./client-work";
import { contractorsReport } from "./contractors";
import { monthsReport, twelveMonths } from "./months";
import { peopleReport } from "./people";
import { receivedReport } from "./received";
import { sheetPdf } from "./sheet-pdf";

type Asked = { tx: Db; member: Member; params: unknown; today: string };

/** Each report by the name in its address. They ask the database the same way their pages do. */
const SHEETS: Record<string, (asked: Asked) => Promise<Sheet[]>> = {
  earned: async ({ tx, member, params, today }) => {
    const asked = reportAsked(params, today);
    const shown = { by: asked.by, currency: member.currency, canManage: member.canManage };
    return [earnedSheet(await report(tx, member, asked), shown, asked)];
  },
  months: async ({ tx, member, params, today }) => [
    (await monthsReport(tx, member, twelveMonths(params, today))).sheet,
  ],
  unbilled: async ({ tx, member, today }) => [(await agedReport(tx, member, today)).sheet],
  payments: async ({ tx, member, params, today }) => [
    (await receivedReport(tx, member, spanFrom(params, today))).sheet,
  ],
  people: async ({ tx, member, params, today }) => [(await peopleReport(tx, member, spanFrom(params, today))).sheet],
  contractors: async ({ tx, member, params, today }) => [
    (await contractorsReport(tx, member, spanFrom(params, today))).sheet,
  ],
  capacity: async ({ tx, member, today }) => {
    const { sheet, tasks } = await capacityReport(tx, member, today);
    return [sheet, tasks];
  },
  client: async ({ tx, member, params, today }) => {
    const { client, ...asked } = clientAsked(params, await clientsToReport(tx, member), today);
    if (!client) throw new Refusal("There is no client to report on yet.");
    return [(await clientReport(tx, member, { client, ...asked })).sheet];
  },
  weeks: async ({ tx, member, today }) => {
    const monday = weekStart(today);
    return [weeksSheet(await earlierWeeks(tx, member, monday), member, monday)];
  },
  daily: async ({ tx, member, params, today }) => [await dailySheet(tx, member, spanFrom(params, today))],
};

export type Download = { name: string; type: string; body: string | Buffer };

/** A report as a file, for whoever is asking. A member is refused one that is about money or other people. */
export async function download(tx: Db, member: Member, params: Record<string, string>): Promise<Download> {
  const name = params.report ?? "earned";
  const make = Object.hasOwn(SHEETS, name) ? SHEETS[name] : undefined;
  if (!make) throw new Refusal("There is no report with that name.");
  const sheets = await make({ tx, member, params, today: localDate(now(), member.timezone) });
  const [sheet] = sheets;
  if (!sheet) throw new Error(`The ${name} report came out empty`);
  const by = name === "earned" ? `-by-${reportAsked(params, "2000-01-01").by}` : "";
  const file = `${name === "earned" ? "report" : name}-${sheet.days.join("-to-")}${by}`;
  if (params.format !== "pdf") return { name: `${file}.csv`, type: "text/csv; charset=utf-8", body: sheetCsv(sheet) };
  const { name: from, address } = await sender(tx, member.workspaceId);
  return { name: `${file}.pdf`, type: "application/pdf", body: await sheetPdf(sheets, { name: from, address }) };
}
