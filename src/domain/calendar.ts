import ICAL from "ical.js";
import { instantAt } from "./time.ts";

export type Meeting = { id: string; title: string; start: Date; end: Date };

/** One calendar may have this many events and repeats in all. Counting them holds up everyone else. */
const MOST_REPEATS = 50_000;
const TOO_MANY = "The calendar has too many repeating meetings";

/**
 * The timed meetings of a calendar that start between two moments, with repeating ones written out.
 * All-day and canceled ones are left out. A time with no zone of its own is in `timezone`.
 */
export function meetingsIn(ics: string, from: Date, to: Date, timezone: string): Meeting[] {
  // Each calendar brings its own zones. They are never shared, or one person's file could shift another's.
  const calendar = new ICAL.Component(ICAL.parse(ics) as unknown[]);
  const events = calendar.getAllSubcomponents("vevent").map((part) => new ICAL.Event(part));
  const moved = events.filter((event) => event.isRecurrenceException());
  const meetings: Meeting[] = [];
  let counted = events.length;

  const add = (event: ICAL.Event, startsAt: ICAL.Time, endsAt: ICAL.Time, id: string) => {
    const start = instantOf(startsAt, timezone);
    const end = instantOf(endsAt, timezone);
    const canceled = String(event.component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED";
    if (canceled || startsAt.isDate || end <= start || start < from || start >= to) return;
    meetings.push({ id, title: event.summary ?? "", start, end });
  };

  for (const event of events) {
    if (event.isRecurrenceException() || !event.startDate) continue;
    if (!event.isRecurring()) {
      add(event, event.startDate, event.endDate, event.uid);
      continue;
    }
    for (const change of moved.filter((other) => other.uid === event.uid)) event.relateException(change);
    const repeats = event.iterator();
    for (;;) {
      if (++counted > MOST_REPEATS) throw new Error(TOO_MANY);
      const next = repeats.next();
      if (!next || instantOf(next, timezone) >= to) break;
      const { item, startDate, endDate } = event.getOccurrenceDetails(next);
      // Named by when it was meant to be, so a moved meeting is still the same one.
      add(item, startDate, endDate, `${event.uid}/${next.toString()}`);
    }
  }
  return meetings.sort((a, b) => a.start.getTime() - b.start.getTime());
}

function instantOf(time: ICAL.Time, timezone: string): Date {
  if (time.zone?.tzid !== "floating") return time.toJSDate();
  const date = [time.year, time.month, time.day].map((part) => String(part).padStart(2, "0")).join("-");
  return instantAt(date, time.hour * 60 + time.minute, timezone);
}

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** The first word of a client's name, when it is long enough to mean them and nobody else. */
function shortName(clientName: string): string {
  const [first = ""] = wordsOf(clientName);
  return first.length >= 4 ? first : "";
}

/**
 * The project of the client a meeting's title names, by full name or by the name's first word.
 * Give the most recently used project first. Null for a meeting that names nobody.
 */
export function projectNamed<P extends { clientName: string }>(title: string, projects: P[]): P | null {
  const said = wordsOf(title);
  const whole = ` ${said.join(" ")} `;
  const full = projects.find((project) => whole.includes(` ${wordsOf(project.clientName).join(" ")} `));
  return full ?? projects.find(({ clientName }) => said.includes(shortName(clientName))) ?? null;
}
