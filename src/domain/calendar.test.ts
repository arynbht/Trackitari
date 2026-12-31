import { describe, expect, test } from "vitest";
import { meetingsIn, projectNamed } from "./calendar";

const NEW_YORK = [
  "BEGIN:VTIMEZONE",
  "TZID:America/New_York",
  "BEGIN:STANDARD",
  "DTSTART:20071104T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
  "TZOFFSETFROM:-0400",
  "TZOFFSETTO:-0500",
  "END:STANDARD",
  "BEGIN:DAYLIGHT",
  "DTSTART:20070311T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
  "TZOFFSETFROM:-0500",
  "TZOFFSETTO:-0400",
  "END:DAYLIGHT",
  "END:VTIMEZONE",
].join("\r\n");
const wrap = (...events: string[]) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:test", NEW_YORK, ...events, "END:VCALENDAR"].join("\r\n");
const event = (...lines: string[]) => ["BEGIN:VEVENT", "DTSTAMP:20261101T000000Z", ...lines, "END:VEVENT"].join("\r\n");
const WEEK = [new Date("2026-12-07T00:00:00Z"), new Date("2026-12-14T00:00:00Z")] as const;
const starts = (ics: string) => meetingsIn(ics, ...WEEK, "UTC").map((m) => m.start.toISOString());

describe("reading a calendar", () => {
  test("a meeting keeps its own time zone, on both sides of the clock change", () => {
    const at = (day: string) =>
      event(`UID:${day}`, "SUMMARY:Call", `DTSTART;TZID=America/New_York:${day}T150000`, "DURATION:PT45M");
    expect(starts(wrap(at("20261209")))).toEqual(["2026-12-09T20:00:00.000Z"]);
    const summer = meetingsIn(wrap(at("20260709")), new Date("2026-07-01"), new Date("2026-08-01"), "UTC");
    expect(summer[0]).toMatchObject({
      title: "Call",
      start: new Date("2026-07-09T19:00:00Z"),
      end: new Date("2026-07-09T19:45:00Z"),
    });
  });

  test("a repeating meeting is written out, without the day taken out and with the one that moved", () => {
    const daily = event(
      "UID:standup",
      "SUMMARY:Standup",
      "DTSTART:20261201T150000Z",
      "DTEND:20261201T151500Z",
      "RRULE:FREQ=DAILY;UNTIL=20261211T235959Z",
      "EXDATE:20261208T150000Z",
    );
    const moved = event(
      "UID:standup",
      "SUMMARY:Standup",
      "RECURRENCE-ID:20261209T150000Z",
      "DTSTART:20261209T170000Z",
      "DTEND:20261209T171500Z",
    );
    expect(starts(wrap(daily, moved))).toEqual([
      "2026-12-07T15:00:00.000Z",
      "2026-12-09T17:00:00.000Z",
      "2026-12-10T15:00:00.000Z",
      "2026-12-11T15:00:00.000Z",
    ]);
  });

  test("leaves out whole days, canceled meetings and other weeks", () => {
    const all = wrap(
      event("UID:a", "DTSTART;VALUE=DATE:20261209", "DTEND;VALUE=DATE:20261210", "SUMMARY:Holiday"),
      event("UID:b", "STATUS:CANCELLED", "DTSTART:20261209T150000Z", "DTEND:20261209T160000Z"),
      event("UID:c", "DTSTART:20261220T150000Z", "DTEND:20261220T160000Z"),
    );
    expect(starts(all)).toEqual([]);
  });

  test("a time with no zone is in the person's own", () => {
    const lunch = wrap(event("UID:a", "SUMMARY:Lunch", "DTSTART:20261209T120000", "DTEND:20261209T130000"));
    expect(meetingsIn(lunch, ...WEEK, "America/Chicago")[0]?.start).toEqual(new Date("2026-12-09T18:00:00Z"));
  });

  test("something that isn't a calendar is an error, not an empty week", () => {
    expect(() => meetingsIn("<html>Sign in</html>", ...WEEK, "UTC")).toThrow();
  });
});

describe("whose meeting it is", () => {
  const projects = [
    { id: "1", clientName: "Harbor Dental" },
    { id: "2", clientName: "Our own work" },
    { id: "3", clientName: "Bay Co" },
  ];

  test("a client's first word or full name decides", () => {
    expect(projectNamed("Call with Harbor", projects)?.id).toBe("1");
    expect(projectNamed("Bay Co: review", projects)?.id).toBe("3");
  });

  test("a private meeting names nobody", () => {
    expect(projectNamed("Dentist, our usual", projects)).toBeNull();
    expect(projectNamed("Harborside dinner", projects)).toBeNull();
    expect(projectNamed("Walk by the bay", projects)).toBeNull();
  });
});

test("a calendar made to repeat without end is refused, not counted", () => {
  const endless = Array.from({ length: 10 }, (_, i) =>
    event(`UID:${i}`, "SUMMARY:Tick", "DTSTART:20200101T000000Z", "DURATION:PT1M", "RRULE:FREQ=MINUTELY"),
  );
  expect(() => starts(wrap(...endless))).toThrow(/too many/);
});
