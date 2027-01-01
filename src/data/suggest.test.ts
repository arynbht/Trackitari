import { asc, eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { instantAt } from "@/domain/time";
import { atWork, ME, only } from "@test/at-work";
import type { Me } from "./me";
import { activity, calendars, folders, suggestions } from "./schema";
import { suggestDay, suggestDays } from "./suggest";
import { acceptSuggestion, dismissSuggestion } from "./time";

const DAY = "2026-12-09";
const NOW = new Date("2026-12-09T20:00:00Z");

/** A clock time as minutes after midnight. */
const at = (hour: number, minute = 0) => hour * 60 + minute;
const moment = (clock: number, date = DAY, me: Me = ME) => instantAt(date, clock, me.timezone);

/** A business with one project, a folder for it, and ways to put things in `activity`. */
async function seen() {
  const work = await atWork();
  const { run, projectId } = work;
  let count = 0;
  const folder = (name: string, more: Partial<typeof folders.$inferInsert> = {}) =>
    run(async (tx) =>
      only(
        await tx
          .insert(folders)
          .values({ path: `/work/${name}`, name, projectId, ...more })
          .returning(),
      ),
    );
  const booking = await folder("harbor-booking");
  const calendar = await run(async (tx) =>
    only(await tx.insert(calendars).values({ name: "Work", address: "https://calendar.example/a" }).returning()),
  );
  const add = (values: Omit<typeof activity.$inferInsert, "externalId">) =>
    run(async (tx) => {
      await tx.insert(activity).values({ externalId: `seen-${++count}`, ...values });
    });
  const commit = (happenedAt: Date, title = "Hold a slot", from: typeof booking = booking) =>
    add({ source: "commits", happenedAt, title, folderId: from.id, projectId: from.projectId });
  const session = (happenedAt: Date) =>
    add({ source: "claude_code", happenedAt, title: "", folderId: booking.id, projectId });
  const meeting = (start: Date, end: Date, title = "Call with Harbor") =>
    add({ source: "calendar", happenedAt: start, endedAt: end, title, calendarId: calendar.id, projectId });
  const suggest = (date = DAY, me: Me = ME, now = NOW) => run((tx) => suggestDay(tx, me, date, now));
  const rows = () => run((tx) => tx.select().from(suggestions).orderBy(asc(suggestions.startedAt)));
  /** Each undecided suggestion's start and end, on the clock of the day it is in. */
  const times = async () =>
    (await rows())
      .filter((row) => !row.decision)
      .map((row) => [row.startedAt.toISOString().slice(11, 16), row.endedAt.toISOString().slice(11, 16)]);
  return { ...work, folder, commit, session, meeting, suggest, rows, times };
}

test("two folders of one project are told apart, even when they have the same name", async () => {
  const { folder, commit, suggest, rows } = await seen();
  await commit(moment(at(10)), "One", await folder("web", { path: "C:\\work\\harbor\\web" }));
  await commit(moment(at(10, 20)), "Two", await folder("web", { path: "C:\\work\\kiosk\\web" }));
  await suggest();
  expect((await rows()).map((row) => row.sourceLabel)).toEqual(["1 commit to harbor/web and 1 to kiosk/web"]);
});

describe("when a suggestion is", () => {
  test("commits and sessions at most 90 minutes apart are one, from half an hour before the first", async () => {
    const { commit, session, suggest, times } = await seen();
    await commit(moment(at(10)));
    await session(moment(at(11, 30)));
    await commit(moment(at(13, 1)));
    await suggest();
    expect(await times()).toEqual([
      ["09:30", "11:30"],
      ["12:31", "13:01"],
    ]);
  });

  test("a meeting that is over keeps its own times, and the commits around it get what is left", async () => {
    const { commit, meeting, suggest, times, rows } = await seen();
    await meeting(moment(at(10)), moment(at(10, 45)));
    await commit(moment(at(10, 15)));
    await commit(moment(at(11, 30)));
    await suggest();
    expect(await times()).toEqual([
      ["09:45", "10:00"],
      ["10:00", "10:45"],
      ["10:45", "11:30"],
    ]);
    expect((await rows()).map((row) => row.source)).toEqual(["commits", "calendar", "commits"]);
  });

  test("a meeting that isn't over yet is not suggested", async () => {
    const { meeting, suggest, times } = await seen();
    await meeting(moment(at(19, 30)), moment(at(20, 30)));
    await suggest();
    expect(await times()).toEqual([]);
  });

  test("time already logged is never suggested", async () => {
    const { commit, meeting, log, suggest, times } = await seen();
    await log(1, { startedAt: moment(at(10)), endedAt: moment(at(11)) });
    await meeting(moment(at(10, 30)), moment(at(11, 30)));
    await commit(moment(at(10, 15)));
    await suggest();
    expect(await times()).toEqual([
      ["09:45", "10:00"],
      ["11:00", "11:30"],
    ]);
  });

  test("a timer that is running counts as logged until now", async () => {
    const { commit, log, suggest, times } = await seen();
    await log(0, { minutes: null, startedAt: moment(at(10)) });
    await commit(moment(at(10, 15)));
    await suggest();
    expect(await times()).toEqual([["09:45", "10:00"]]);
  });

  test("what was accepted or dismissed is never suggested again", async () => {
    const { run, commit, meeting, suggest, times, rows } = await seen();
    await meeting(moment(at(9)), moment(at(9, 30)));
    await commit(moment(at(14)));
    await suggest();
    const [first, second] = await rows();
    await run((tx) => acceptSuggestion(tx, ME, first?.id ?? "", NOW));
    await run((tx) => dismissSuggestion(tx, second?.id ?? "", NOW));
    await suggest();
    expect(await times()).toEqual([]);
    expect(await rows()).toHaveLength(2);
  });

  test("a suggestion goes when what it was from has gone", async () => {
    const { run, commit, suggest, rows } = await seen();
    await commit(moment(at(10)));
    await suggest();
    await run(async (tx) => {
      await tx.delete(activity);
    });
    await suggest();
    expect(await rows()).toEqual([]);
  });

  test("another day's suggestions are left alone", async () => {
    const { commit, suggest, rows } = await seen();
    await commit(moment(at(10), "2026-12-08"));
    await suggest("2026-12-08");
    await suggest();
    expect(await rows()).toMatchObject([{ workDate: "2026-12-08" }]);
  });
});

describe("a page that is open", () => {
  test("a suggestion that is still right keeps its id", async () => {
    const { commit, suggest, rows } = await seen();
    await commit(moment(at(10)), "Hold a slot");
    await suggest();
    const [before] = await rows();
    await commit(moment(at(9, 45)), "Release held slots");
    await commit(moment(at(14)));
    await suggest();
    const [early] = await rows();
    expect(early?.id).not.toBe(before?.id);

    await suggest();
    const again = await rows();
    await commit(moment(at(9, 50)), "Add a test");
    await suggest();
    expect((await rows()).map((row) => row.id)).toEqual(again.map((row) => row.id));
    expect((await rows())[0]?.note).toBe("Release held slots, Add a test, Hold a slot");
  });

  test("meetings at the same time give one suggestion, the first", async () => {
    const { meeting, suggest, rows } = await seen();
    await meeting(moment(at(10)), moment(at(11)), "Harbor planning");
    await meeting(moment(at(10)), moment(at(11)), "Harbor review");
    await suggest();
    expect(await rows()).toMatchObject([{ note: "Harbor planning" }]);
  });
});

describe("what a suggestion says", () => {
  test("commits are counted with the folder's name, and the note is their titles, each once", async () => {
    const { commit, suggest, rows, projectId } = await seen();
    await commit(moment(at(10)), "Hold a slot");
    await commit(moment(at(10, 10)), "Release held slots");
    await commit(moment(at(10, 20)), "Hold a slot");
    await suggest();
    expect(await rows()).toMatchObject([
      {
        projectId,
        workDate: DAY,
        source: "commits",
        sourceLabel: "3 commits to harbor-booking",
        note: "Hold a slot, Release held slots",
        decision: null,
      },
    ]);
  });

  test("a coding session with no commits says where it was", async () => {
    const { session, suggest, rows } = await seen();
    await session(moment(at(10)));
    await suggest();
    expect(await rows()).toMatchObject([
      { source: "claude_code", sourceLabel: "Claude Code in harbor-booking", note: "" },
    ]);
  });

  test("a meeting says it is from the calendar, with its title as the note", async () => {
    const { meeting, suggest, rows } = await seen();
    await meeting(moment(at(10)), moment(at(11)));
    await suggest();
    expect(await rows()).toMatchObject([
      { source: "calendar", sourceLabel: "From your calendar", note: "Call with Harbor" },
    ]);
  });
});

describe("whose work it was", () => {
  test("a folder with no project gives a suggestion with no project", async () => {
    const { folder, commit, suggest, rows } = await seen();
    await commit(moment(at(10)), "Start", await folder("new-site", { projectId: null }));
    await suggest();
    expect(await rows()).toMatchObject([{ projectId: null, sourceLabel: "1 commit to new-site" }]);
  });

  test("two folders with no project are never put together", async () => {
    const { folder, commit, suggest, rows } = await seen();
    await commit(moment(at(10)), "Start", await folder("new-site", { projectId: null }));
    await commit(moment(at(11)), "Start", await folder("other-site", { projectId: null }));
    await suggest();
    expect((await rows()).map((row) => row.sourceLabel)).toEqual(["1 commit to new-site", "1 commit to other-site"]);
  });

  test("a folder that is not for a client gives nothing", async () => {
    const { run, folder, commit, suggest, rows } = await seen();
    const own = await folder("garden", { projectId: null });
    await commit(moment(at(10)), "Plant", own);
    await suggest();
    await run(async (tx) => {
      await tx.update(folders).set({ notForAClient: true }).where(eq(folders.id, own.id));
    });
    await suggest();
    expect(await rows()).toEqual([]);
  });
});

describe("days", () => {
  const NEW_YORK: Me = { timezone: "America/New_York", currency: "USD" };
  const days = async (business: Awaited<ReturnType<typeof seen>>) =>
    (await business.rows()).map(({ workDate, startedAt, endedAt }) => [
      workDate,
      startedAt.toISOString(),
      endedAt.toISOString(),
    ]);

  test("each day something happened on is done once, by the person's own calendar", async () => {
    const business = await seen();
    const moments = [moment(at(22), "2026-12-07", NEW_YORK), moment(at(23), "2026-12-07", NEW_YORK)];
    for (const happened of moments) await business.commit(happened);
    await business.run((tx) => suggestDays(tx, NEW_YORK, moments, NOW));
    expect(await days(business)).toEqual([["2026-12-07", "2026-12-08T02:30:00.000Z", "2026-12-08T04:00:00.000Z"]]);
  });

  test("work past midnight is split between the two days", async () => {
    const business = await seen();
    const moments = [moment(at(23, 50), "2026-12-07"), moment(at(0, 40), "2026-12-08")];
    for (const happened of moments) await business.commit(happened);
    await business.run((tx) => suggestDays(tx, ME, moments, NOW));
    expect(await days(business)).toEqual([
      ["2026-12-07", "2026-12-07T23:20:00.000Z", "2026-12-08T00:00:00.000Z"],
      ["2026-12-08", "2026-12-08T00:00:00.000Z", "2026-12-08T00:40:00.000Z"],
    ]);
  });

  test("what was committed after midnight is told on the day it was, and work before it on the day before", async () => {
    const business = await seen();
    const moments = [moment(at(23, 50), "2026-12-07"), moment(at(0, 40), "2026-12-08")];
    await business.commit(moments[0]!, "Before midnight");
    await business.commit(moments[1]!, "After midnight");
    await business.run((tx) => suggestDays(tx, ME, [moments[1]!], NOW));
    const notes = await business.run((tx) =>
      tx
        .select({ date: suggestions.workDate, note: suggestions.note })
        .from(suggestions)
        .orderBy(suggestions.startedAt),
    );
    expect(notes).toEqual([
      { date: "2026-12-07", note: "Before midnight" },
      { date: "2026-12-08", note: "After midnight" },
    ]);
  });

  test("the half hour before a commit just after midnight is the day before's", async () => {
    const business = await seen();
    const early = moment(at(0, 12), "2026-12-08");
    await business.commit(early);
    await business.run((tx) => suggestDays(tx, ME, [early], NOW));
    expect(await days(business)).toEqual([
      ["2026-12-07", "2026-12-07T23:42:00.000Z", "2026-12-08T00:00:00.000Z"],
      ["2026-12-08", "2026-12-08T00:00:00.000Z", "2026-12-08T00:12:00.000Z"],
    ]);
  });

  test("a meeting past midnight is the first day's, and the next day gets none of its minutes", async () => {
    const business = await seen();
    await business.meeting(moment(at(23), "2026-12-07"), moment(at(1), "2026-12-08"));
    await business.commit(moment(at(1, 30), "2026-12-08"));
    await business.suggest("2026-12-07");
    await business.suggest("2026-12-08");
    expect(await days(business)).toEqual([
      ["2026-12-07", "2026-12-07T23:00:00.000Z", "2026-12-08T01:00:00.000Z"],
      ["2026-12-08", "2026-12-08T01:00:00.000Z", "2026-12-08T01:30:00.000Z"],
    ]);
  });

  test("the night the clocks go forward, half an hour before is half an hour", async () => {
    const business = await seen();
    // 3:10, ten minutes after the clocks jumped from 2:00 to 3:00.
    await business.commit(new Date("2027-03-14T07:10:00Z"));
    await business.suggest("2027-03-14", NEW_YORK, new Date("2027-03-15T12:00:00Z"));
    expect(await days(business)).toEqual([["2027-03-14", "2027-03-14T06:40:00.000Z", "2027-03-14T07:10:00.000Z"]]);
  });

  test("the night the clocks go back, the hour that comes twice is counted twice", async () => {
    const business = await seen();
    // 1:30 the first time, then 1:30 again an hour later.
    await business.commit(new Date("2027-11-07T05:30:00Z"));
    await business.commit(new Date("2027-11-07T06:30:00Z"));
    await business.suggest("2027-11-07", NEW_YORK, new Date("2027-11-08T12:00:00Z"));
    expect(await days(business)).toEqual([["2027-11-07", "2027-11-07T05:00:00.000Z", "2027-11-07T06:30:00.000Z"]]);
  });
});
