import { describe, expect, test } from "vitest";
import { atWork, only, toldWhy } from "@test/at-work";
import { dayTotals } from "@/domain/day";
import { instantAt } from "@/domain/time";
import { daysOf } from "./days";
import { projects, suggestions, tasks, timeEntries } from "./schema";
import * as time from "./time";

const DAY = "2026-12-09";
const ME = { timezone: "America/New_York", currency: "USD" };
const at = (minutes: number) => instantAt(DAY, minutes, ME.timezone);

async function setUp() {
  const { run, projectId, clientId } = await atWork();
  const input = { projectId, date: DAY, start: 540, minutes: 60, note: "Work" };
  const add = (more: Partial<time.EntryInput> = {}, now = at(700)) =>
    run((tx) => time.addEntry(tx, ME, { ...input, ...more }, now));
  const change = (id: string, more: Partial<time.EntryInput> = {}) =>
    run((tx) => time.changeEntry(tx, ME, id, { ...input, ...more }, at(700)));
  const blocks = async (now = at(1000)) => only(await run((tx) => daysOf(tx, ME, DAY, DAY, now))).blocks;
  return { run, projectId, clientId, add, change, blocks };
}

describe("adding time", () => {
  test("late evening work stays on the day it was done", async () => {
    const { add, blocks } = await setUp();
    await add({ start: 22 * 60 + 30 }, at(1439));
    expect(await blocks()).toMatchObject([{ start: 1350, minutes: 60, rateCents: 10000 }]);
  });

  test("two clients can't have the same hour", async () => {
    const { add } = await setUp();
    await add();
    expect(await toldWhy(add({ start: 570 }))).toBe("You already have Harbor from 9:00 to 10:00.");
    await add({ start: 600 });
    await add({ start: null });
  });

  test("a change is checked against other time, not against itself", async () => {
    const { add, change, blocks } = await setUp();
    const id = await add();
    await change(id, { start: 550, minutes: 90 });
    expect(await blocks()).toMatchObject([{ id, start: 550, minutes: 90 }]);
  });
});

describe("the timer", () => {
  test("runs, counts up, and stops at whole minutes", async () => {
    const { run, projectId, blocks } = await setUp();
    await run((tx) => time.startTimer(tx, ME, projectId, "Home page", at(746)));
    expect(await blocks(at(827))).toMatchObject([{ kind: "running", minutes: 81, source: "Since 12:26" }]);
    await run((tx) => time.stopTimer(tx, at(827)));
    await run((tx) => time.stopTimer(tx, at(900)));
    expect(await blocks()).toMatchObject([{ kind: "done", minutes: 81 }]);
  });

  test("only one runs at a time", async () => {
    const { run, projectId } = await setUp();
    const begin = () => run((tx) => time.startTimer(tx, ME, projectId, "", at(540)));
    await begin();
    expect(await toldWhy(begin())).toMatch(/timer/);
  });

  test("one left on for days asks when it stopped, and is never saved as a day of work", async () => {
    const { run, projectId } = await setUp();
    await run((tx) => time.startTimer(tx, ME, projectId, "", at(540)));
    const late = new Date(at(540).getTime() + 26 * 3_600_000);
    expect(await toldWhy(run((tx) => time.stopTimer(tx, late)))).toMatch(/more than a day/);
    expect(await run((tx) => time.timerFromAnotherDay(tx, "2026-12-10"))).toMatchObject({ workDate: DAY });
  });
});

describe("a draft from the app", () => {
  async function drafted(more: Partial<typeof suggestions.$inferInsert> = {}) {
    const s = await setUp();
    const { id } = await s.run(async (tx) =>
      only(
        await tx
          .insert(suggestions)
          .values({
            projectId: s.projectId,
            workDate: DAY,
            startedAt: at(705),
            endedAt: at(746),
            note: "Fixed it",
            source: "commits",
            sourceLabel: "3 commits to site",
            ...more,
          })
          .returning(),
      ),
    );
    return { ...s, accept: () => s.run((tx) => time.acceptSuggestion(tx, ME, id, at(827))), id };
  }

  test("shows as missing until someone accepts it, and accepting twice logs it once", async () => {
    const { accept, blocks } = await drafted();
    expect(dayTotals(await blocks())).toMatchObject({ minutes: 0, missingMinutes: 41, missingCents: 6833 });
    await accept();
    await accept();
    expect(await blocks()).toMatchObject([
      { kind: "done", minutes: 41, note: "Fixed it", source: "From 3 commits to site" },
    ]);
  });

  test("a meeting isn't said to be from from the calendar", async () => {
    const { accept, blocks } = await drafted({ source: "calendar", sourceLabel: "From your calendar" });
    await accept();
    expect(await blocks()).toMatchObject([{ source: "From your calendar" }]);
  });

  test("in the hour that comes twice is logged when it was", async () => {
    // 1:10 in the morning for the second time, after the clocks went back.
    const startedAt = new Date("2026-11-01T06:10:00Z");
    const endedAt = new Date("2026-11-01T06:40:00Z");
    const { run, accept } = await drafted({ workDate: "2026-11-01", startedAt, endedAt });
    await accept();
    expect(await run((tx) => tx.select().from(timeEntries))).toMatchObject([{ startedAt, endedAt, minutes: 30 }]);
  });

  test("a break is gone for good", async () => {
    const { run, id, accept, blocks } = await drafted();
    await run((tx) => time.dismissSuggestion(tx, id, at(827)));
    await accept();
    expect(await blocks()).toEqual([]);
  });
});

describe("changing time", () => {
  test("only the unfinished tasks of a project are offered", async () => {
    const { run, projectId } = await setUp();
    const add = (name: string, doneAt: Date | null) =>
      run(async (tx) => only(await tx.insert(tasks).values({ projectId, name, doneAt }).returning()));
    const open = await add("Home page", null);
    await add("Logo", at(100));
    expect(await run(time.timeProjects)).toMatchObject([{ tasks: [{ id: open.id, name: "Home page" }] }]);
  });

  test("time keeps its task until it moves to another project", async () => {
    const { run, projectId, clientId, add, change, blocks } = await setUp();
    const [task, other] = await run(async (tx) => [
      only(await tx.insert(tasks).values({ projectId, name: "Home page" }).returning()),
      only(await tx.insert(projects).values({ clientId, name: "Other" }).returning()),
    ]);
    const id = await add({ taskId: task.id });
    await change(id, { note: "Again" });
    expect(await blocks()).toMatchObject([{ note: "Again", task: { name: "Home page" } }]);
    await change(id, { projectId: other.id });
    expect(await blocks()).toMatchObject([{ projectName: "Other", task: null }]);
  });

  test("a new length keeps the start, and stops at the next piece of time", async () => {
    const { run, add, blocks } = await setUp();
    const id = await add();
    await add({ start: 630 });
    const length = (minutes: number) => run((tx) => time.changeLength(tx, ME, id, minutes, at(700)));
    await length(90);
    expect((await blocks())[0]).toMatchObject({ start: 540, minutes: 90, note: "Work" });
    expect(await toldWhy(length(120))).toMatch(/You already have/);
  });

  test("time moved to a project nobody pays for by the hour stops being billable", async () => {
    const { run, clientId, add, change, blocks } = await setUp();
    const values = { clientId, name: "Fixed", fixedCents: 500000, billable: false };
    const fixed = await run(async (tx) => only(await tx.insert(projects).values(values).returning()));
    const id = await add();
    await change(id, { projectId: fixed.id });
    expect(await blocks()).toMatchObject([{ billable: false }]);
    await change(id);
    expect(await blocks()).toMatchObject([{ billable: true }]);
  });
});
