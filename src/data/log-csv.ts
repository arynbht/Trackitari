import { writeCsv } from "@/domain/csv";
import { blockAmount } from "@/domain/day";
import { STATE_NAMES } from "@/domain/log-state";
import { formatMinutes } from "@/domain/time";
import type { LogRow } from "./time-log";

const plain = (cents: number) => (cents / 100).toFixed(2);
const clock = (minute: number) => `${Math.floor(minute / 60) % 24}:${String(minute % 60).padStart(2, "0")}`;

type Column = [title: string, value: (row: LogRow & { date: string }) => string];

/** The time log for a spreadsheet. */
export function logCsv(rows: (LogRow & { date: string })[], currency: string): string {
  const columns: Column[] = [
    ["Date", ({ date }) => date],
    ["Started", ({ block }) => (block.start === null ? "" : clock(block.start))],
    ["Ended", ({ block }) => (block.start === null ? "" : clock(block.start + block.minutes))],
    ["Client", ({ block }) => block.clientName],
    ["Project", ({ block }) => block.projectName],
    ["Task", ({ block }) => block.task?.name ?? ""],
    ["Note", ({ block }) => block.note],
    ["From", ({ from }) => from],
    ["Hours", ({ block }) => formatMinutes(block.minutes)],
    ["Hours charged", ({ block }) => formatMinutes(block.chargeMinutes)],
    [`Rate (${currency})`, ({ block }) => plain(block.rateCents)],
    [`Amount (${currency})`, ({ block }) => plain(blockAmount(block))],
    ["State", ({ state }) => STATE_NAMES[state]],
  ];
  return writeCsv([columns.map(([title]) => title), ...rows.map((row) => columns.map(([, value]) => value(row)))]);
}
