import { expect, test } from "vitest";
import { refusal } from "@test/database";
import { readCalendar } from "./read-calendar";

const calendar = (rule: string) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:test",
    "BEGIN:VEVENT",
    "UID:1",
    "SUMMARY:Call with Harbor",
    "DTSTART:20261209T150000Z",
    "DURATION:PT30M",
    ...(rule ? [rule] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
const asked = { from: new Date("2026-12-07T00:00:00Z"), to: new Date("2026-12-14T00:00:00Z"), timezone: "UTC" };

test("reads a calendar", async () => {
  expect(await readCalendar({ ics: calendar(""), ...asked })).toEqual([
    {
      id: "1",
      title: "Call with Harbor",
      start: new Date("2026-12-09T15:00:00Z"),
      end: new Date("2026-12-09T15:30:00Z"),
    },
  ]);
});

test("a rule that never matches is given up on, and holds up nobody", async () => {
  const never = calendar("RRULE:FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30");
  expect(await refusal(readCalendar({ ics: never, ...asked }, 1500))).toMatch(/too long/);
});

test("two are read at once, and the rest wait their turn", async () => {
  const never = calendar("RRULE:FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30");
  const started = performance.now();
  const slow = [1, 2, 3].map(() => refusal(readCalendar({ ics: never, ...asked }, 400)));
  const fine = readCalendar({ ics: calendar(""), ...asked });
  expect(await Promise.all(slow)).toHaveLength(3);
  expect(performance.now() - started).toBeGreaterThan(790);
  expect(await fine).toHaveLength(1);
});

test("something that isn't a calendar says so", async () => {
  expect(await refusal(readCalendar({ ics: "<html>", ...asked }))).toMatch(/couldn't be read/);
});
