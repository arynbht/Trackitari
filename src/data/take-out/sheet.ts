import { plainAmount, writeCsv } from "@/domain/csv";
import { formatMinutes, localDate } from "@/domain/time";
import type { ZipFile } from "@/domain/zip";

export type Column<R> = [title: string, value: (row: R) => string];

/** One kind of thing as a file for a spreadsheet. It has its headings even when there is nothing of the kind. */
export const sheet = <R>(name: string, columns: Column<R>[], rows: R[]): ZipFile => [
  `${name}.csv`,
  writeCsv([columns.map(([title]) => title), ...rows.map((row) => columns.map(([, value]) => value(row)))]),
];

export const money = (cents: number | null): string => (cents === null ? "" : plainAmount(cents));
export const hours = (minutes: number | null): string => (minutes === null ? "" : formatMinutes(minutes));
export const yesNo = (yes: boolean): string => (yes ? "Yes" : "No");
export const percent = (basisPoints: number): string => String(basisPoints / 100);
export const word = (key: string): string => key.charAt(0).toUpperCase() + key.slice(1);

/** The person's own day a moment was on. */
export const dayIn = (timezone: string) => (moment: Date | null) => (moment ? localDate(moment, timezone) : "");
