import { asc } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import type { Meeting } from "@/domain/calendar";
import { atWork, ME } from "@test/at-work";
import { activity, calendars, clients, folders, suggestions } from "./schema";
import { keepCommits, keepMeetings, keepSessions } from "./seen";
import { addCalendar, addFolder, assignFolder } from "./tools";

const NOW = new Date("2026-12-09T20:00:00Z");
const WINDOW = { from: new Date("2026-11-25T00:00:00Z"), to: new Date("2026-12-16T00:00:00Z") };
const at = (clock: string, date = "2026-12-09") => new Date(`${date}T${clock}:00Z`);

/** A business whose one client is Harbor, and ways to keep things and read them back. */
async function watching() {
  const work = await atWork();
  const { run, projectId } = work;
  const folder = (path: string, forProject: string | null = projectId) =>
    run(async (tx) => {
      const id = await addFolder(tx, { path, name: path.split(/[\\/]/).at(-1) ?? path });
      if (forProject) await assignFolder(tx, ME, id, { projectId: forProject }, NOW);
      return id;
    });
  const commits = (folderId: string, ...seen: [hash: string, at: Date][]) =>
    run((tx) =>
      keepCommits(
        tx,
        ME,
        folderId,
        seen.map(([hash, moment]) => ({ hash, at: moment.getTime(), title: "Hold a slot" })),
        NOW,
      ),
    );
  const sessions = (...marks: [folder: string, at: Date][]) =>
    run((tx) =>
      keepSessions(
        tx,
        ME,
        marks.map(([path, moment]) => ({ folder: path, at: moment.getTime() })),
        NOW,
      ),
    );
  const calendarId = await run((tx) => addCalendar(tx, { name: "Work", address: "https://calendar.example/a" }));
  const meetings = (seen: Meeting[], window = WINDOW) =>
    run((tx) => keepMeetings(tx, ME, calendarId, seen, window, NOW));
  const kept = () => run((tx) => tx.select().from(activity).orderBy(asc(activity.happenedAt)));
  const times = async () =>
    (await run((tx) => tx.select().from(suggestions).orderBy(asc(suggestions.startedAt)))).map((row) => [
      row.startedAt.toISOString().slice(5, 16),
      row.endedAt.toISOString().slice(5, 16),
    ]);
  return { ...work, folder, commits, sessions, calendarId, meetings, kept, times };
}

const meeting = (id: string, start: Date, end: Date, title = "Call with Harbor"): Meeting => ({
  id,
  title,
  start,
  end,
});

describe("commits", () => {
  test("each is saved once, and its day is suggested", async () => {
    const { folder, commits, kept, times, projectId } = await watching();
    const booking = await folder("/work/booking");
    expect(await commits(booking, ["a1", at("10:00")])).toBe(1);
    expect(await commits(booking, ["a1", at("10:00")], ["b2", at("10:20")])).toBe(1);
    expect(await kept()).toMatchObject([
      { externalId: "a1", source: "commits", folderId: booking, projectId, title: "Hold a slot" },
      { externalId: "b2" },
    ]);
    expect(await times()).toEqual([["12-09T09:30", "12-09T10:20"]]);
  });

  test("the same commit in two folders is kept for the first", async () => {
    const { folder, commits, kept } = await watching();
    const first = await folder("/work/booking");
    const copy = await folder("/work/booking-copy");
    await commits(first, ["a1", at("10:00")]);
    await commits(copy, ["a1", at("10:00")]);
    expect((await kept()).map((row) => row.folderId)).toEqual([first]);
  });

  test("a title too long to keep is cut short", async () => {
    const { run, folder, kept } = await watching();
    const booking = await folder("/work/booking");
    const long = { hash: "a1", at: at("10:00").getTime(), title: "x".repeat(900) };
    await run((tx) => keepCommits(tx, ME, booking, [long], NOW));
    expect((await kept())[0]?.title).toHaveLength(500);
  });

  test("a folder removed while it was read keeps nothing", async () => {
    const { run, folder, commits, kept } = await watching();
    const booking = await folder("/work/booking");
    await run((tx) => tx.delete(folders));
    expect(await commits(booking, ["a1", at("10:00")])).toBe(0);
    expect(await kept()).toEqual([]);
  });
});

describe("sessions", () => {
  test("each is saved once, in the folder it ran in or the nearest one above it", async () => {
    const { folder, sessions, kept, times } = await watching();
    const work = await folder("/work", null);
    const booking = await folder("/work/booking");
    const marks: [string, Date][] = [
      ["/work/booking/web/src", at("10:00")],
      ["/work/booking", at("10:10")],
      ["/work/booking-old", at("14:00")],
      ["/elsewhere", at("16:00")],
    ];
    expect(await sessions(...marks)).toBe(3);
    expect(await sessions(...marks)).toBe(0);
    const seconds = (moment: Date) => moment.getTime() / 1000;
    expect((await kept()).map((row) => row.externalId)).toEqual([
      `${booking}/${seconds(at("10:00"))}`,
      `${booking}/${seconds(at("10:10"))}`,
      `${work}/${seconds(at("14:00"))}`,
    ]);
    expect(await times()).toEqual([
      ["12-09T09:30", "12-09T10:10"],
      ["12-09T13:30", "12-09T14:00"],
    ]);
  });

  test("on Windows either kind of slash and any capitals are the same folder", async () => {
    const { folder, sessions, kept } = await watching();
    const booking = await folder("C:\\Users\\pike\\Projects\\Booking");
    await sessions(["c:/users/PIKE/projects/booking/web", at("10:00")]);
    expect((await kept()).map((row) => row.folderId)).toEqual([booking]);
  });

  test("elsewhere capitals make another folder", async () => {
    const { folder, sessions, kept } = await watching();
    await folder("/work/Booking");
    await sessions(["/work/booking", at("10:00")]);
    expect(await kept()).toEqual([]);
  });

  test("a folder added inside another takes its sessions over, so none is counted twice", async () => {
    const { folder, sessions, kept } = await watching();
    await folder("/work", null);
    await sessions(["/work/booking", at("10:00")]);
    const booking = await folder("/work/booking");
    expect(await sessions(["/work/booking", at("10:00")])).toBe(1);
    expect((await kept()).map((row) => row.folderId)).toEqual([booking]);
  });
});

describe("meetings", () => {
  test("only those that name a client are kept, and their days suggested", async () => {
    const { meetings, kept, times, calendarId, projectId } = await watching();
    const seen = [meeting("one", at("10:00"), at("10:30")), meeting("two", at("12:00"), at("13:00"), "Dentist")];
    expect(await meetings(seen)).toBe(1);
    expect(await meetings(seen)).toBe(0);
    expect(await kept()).toMatchObject([
      { externalId: `${calendarId}/one`, source: "calendar", calendarId, projectId, title: "Call with Harbor" },
    ]);
    expect(await times()).toEqual([["12-09T10:00", "12-09T10:30"]]);
  });

  test("one read before it happens is suggested at the first read after it is over", async () => {
    const { run, calendarId, times } = await watching();
    const seen = [meeting("one", at("10:00"), at("10:30"))];
    const readAt = (now: Date) => run((tx) => keepMeetings(tx, ME, calendarId, seen, WINDOW, now));
    await readAt(at("08:00"));
    expect(await times()).toEqual([]);
    expect(await readAt(at("20:00"))).toBe(1);
    expect(await times()).toEqual([["12-09T10:00", "12-09T10:30"]]);
    expect(await readAt(at("20:05"))).toBe(0);
  });

  test("one that moved is updated, on both days", async () => {
    const { meetings, kept, times } = await watching();
    await meetings([meeting("one", at("10:00", "2026-12-08"), at("10:30", "2026-12-08"))]);
    expect(await meetings([meeting("one", at("11:00"), at("12:00"))])).toBe(1);
    expect(await kept()).toHaveLength(1);
    expect(await times()).toEqual([["12-09T11:00", "12-09T12:00"]]);
  });

  test("one that went away inside the window is removed, and one outside it stays", async () => {
    const { meetings, kept, times } = await watching();
    const old = meeting("old", at("10:00", "2026-12-01"), at("11:00", "2026-12-01"));
    await meetings([old, meeting("one", at("10:00"), at("10:30"))]);
    expect(await meetings([], { ...WINDOW, from: at("00:00", "2026-12-02") })).toBe(1);
    expect((await kept()).map((row) => row.happenedAt)).toEqual([old.start]);
    expect(await times()).toEqual([["12-01T10:00", "12-01T11:00"]]);
  });

  test("one that no longer names a client is removed", async () => {
    const { meetings, kept, times } = await watching();
    await meetings([meeting("one", at("10:00"), at("10:30"))]);
    await meetings([meeting("one", at("10:00"), at("10:30"), "Dentist")]);
    expect(await kept()).toEqual([]);
    expect(await times()).toEqual([]);
  });

  test("a meeting past midnight that goes away gives the next day its time back", async () => {
    const { folder, commits, meetings, times } = await watching();
    await meetings([meeting("one", at("23:00", "2026-12-07"), at("01:00", "2026-12-08"))]);
    await commits(await folder("/work/booking"), ["a1", at("01:30", "2026-12-08")]);
    await meetings([]);
    expect(await times()).toEqual([["12-08T01:00", "12-08T01:30"]]);
  });

  test("an archived client is not named", async () => {
    const { run, meetings, kept } = await watching();
    await run((tx) => tx.update(clients).set({ archivedAt: NOW }));
    await meetings([meeting("one", at("10:00"), at("10:30"))]);
    expect(await kept()).toEqual([]);
  });

  test("a calendar removed while it was read keeps nothing", async () => {
    const { run, meetings, kept } = await watching();
    await run((tx) => tx.delete(calendars));
    expect(await meetings([meeting("one", at("10:00"), at("10:30"))])).toBe(0);
    expect(await kept()).toEqual([]);
  });
});
