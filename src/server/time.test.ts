import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { first, refusal, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { projects, suggestions, tasks, timeEntries } from "@/db/schema";
import { dayTotals } from "@/domain/day";
import { instantAt } from "@/domain/time";
import { daysOf } from "./days";
import type { Member } from "./member";
import * as time from "./time";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const DAY = "2026-12-09";
const TZ = "America/New_York";
const at = (minutes: number) => instantAt(DAY, minutes, TZ);

async function setUp() {
  const ws = await d.workspace();
  const member: Member = {
    userId: ws.owner,
    name: "Person",
    email: "",
    role: "owner",
    canManage: true,
    workspaceId: ws.id,
    workspaceName: "",
    currency: "USD",
    timezone: TZ,
  };
  const input = { projectId: ws.projectId, date: DAY, start: 540, minutes: 60, note: "Work" };
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const today = async (now = at(1000)) => first(await run((tx) => daysOf(tx, member, DAY, DAY, now)));
  return { ws, member, input, run, today };
}

type Setup = Awaited<ReturnType<typeof setUp>>;

describe("adding time", () => {
  test("late evening work stays on the day it was done", async () => {
    const { member, input, run, today } = await setUp();
    await run((tx) => time.addEntry(tx, member, { ...input, start: 22 * 60 + 30 }, at(1439)));
    expect((await today()).blocks).toMatchObject([{ start: 1350, minutes: 60, rateCents: 10000 }]);
  });

  test("two clients can't have the same hour", async () => {
    const { member, input, run } = await setUp();
    await run((tx) => time.addEntry(tx, member, input, at(700)));
    const over = run((tx) => time.addEntry(tx, member, { ...input, start: 570 }, at(700)));
    expect(await refusal(over)).toMatch(/You already have .* from 9:00 to 10:00/);
    await run((tx) => time.addEntry(tx, member, { ...input, start: 600 }, at(700)));
    await run((tx) => time.addEntry(tx, member, { ...input, start: null }, at(700)));
  });

  test("a change is checked against other time, not against itself", async () => {
    const { member, input, run, today } = await setUp();
    const id = await run((tx) => time.addEntry(tx, member, input, at(700)));
    await run((tx) => time.changeEntry(tx, member, id, { ...input, start: 550, minutes: 90 }, at(700)));
    expect((await today()).blocks).toMatchObject([{ id, start: 550, minutes: 90 }]);
  });
});

describe("the timer", () => {
  test("runs, counts up, and stops at whole minutes", async () => {
    const { ws, member, run, today } = await setUp();
    await run((tx) => time.startTimer(tx, member, ws.projectId, "Home page", at(746)));
    expect((await today(at(827))).blocks).toMatchObject([{ kind: "running", minutes: 81, source: "Since 12:26" }]);
    await run((tx) => time.stopTimer(tx, member, at(827)));
    await run((tx) => time.stopTimer(tx, member, at(900)));
    expect((await today()).blocks).toMatchObject([{ kind: "done", minutes: 81 }]);
  });

  test("only one runs at a time", async () => {
    const { ws, member, run } = await setUp();
    const begin = () => run((tx) => time.startTimer(tx, member, ws.projectId, "", at(540)));
    await begin();
    expect(await refusal(begin())).toMatch(/one_running_timer/);
  });

  test("one left on for days asks when it stopped, and is never saved as a day of work", async () => {
    const { ws, member, run } = await setUp();
    await run((tx) => time.startTimer(tx, member, ws.projectId, "", at(540)));
    const late = new Date(at(540).getTime() + 26 * 3_600_000);
    expect(await refusal(run((tx) => time.stopTimer(tx, member, late)))).toMatch(/more than a day/);
    expect(await run((tx) => time.timerFromAnotherDay(tx, member, "2026-12-10"))).toMatchObject({ workDate: DAY });
  });
});

describe("a draft from the app", () => {
  const draft = async (tx: Db, member: Member, projectId: string | null) =>
    first(
      await tx
        .insert(suggestions)
        .values({
          workspaceId: member.workspaceId,
          userId: member.userId,
          projectId,
          workDate: DAY,
          startedAt: at(705),
          endedAt: at(746),
          note: "Fixed it",
          source: "github",
          sourceLabel: "3 commits to site",
        })
        .returning(),
    ).id;

  test("shows as missing until someone accepts it, and accepting twice logs it once", async () => {
    const { ws, member, run, today } = await setUp();
    const id = await run((tx) => draft(tx, member, ws.projectId));
    expect(dayTotals((await today()).blocks)).toMatchObject({ minutes: 0, missingMinutes: 41, missingCents: 6833 });
    await run((tx) => time.acceptSuggestion(tx, member, id, at(827)));
    await run((tx) => time.acceptSuggestion(tx, member, id, at(827)));
    expect((await today()).blocks).toMatchObject([{ kind: "done", minutes: 41, note: "Fixed it" }]);
  });

  test("a break is gone for good", async () => {
    const { ws, member, run, today } = await setUp();
    const id = await run((tx) => draft(tx, member, ws.projectId));
    await run((tx) => time.dismissSuggestion(tx, member, id, at(827)));
    await run((tx) => time.acceptSuggestion(tx, member, id, at(827)));
    expect((await today()).blocks).toEqual([]);
  });

  test("nobody can accept someone else's", async () => {
    const { ws, member, run } = await setUp();
    const id = await run((tx) => draft(tx, member, ws.projectId));
    const other = await d.join(ws.id, "manager");
    await d.as(other, (tx) => time.acceptSuggestion(tx, { ...member, userId: other }, id, at(827)));
    expect(await d.as(other, (tx) => tx.select().from(timeEntries))).toEqual([]);
  });
});

describe("time a device sends twice", () => {
  test("is logged once", async () => {
    const { member, input, run, today } = await setUp();
    const id = crypto.randomUUID();
    await run((tx) => time.addEntry(tx, member, input, at(700), undefined, id));
    await run((tx) => time.addEntry(tx, member, input, at(700), undefined, id));
    expect((await today()).blocks).toMatchObject([{ id, minutes: 60 }]);
  });

  test("can't take the place of someone else's", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    const id = crypto.randomUUID();
    await theirs.run((tx) => time.addEntry(tx, theirs.member, theirs.input, at(700), undefined, id));
    const copied = mine.run((tx) => time.addEntry(tx, mine.member, mine.input, at(700), undefined, id));
    expect(await refusal(copied)).toBe("That time couldn't be saved. Add it again.");
    expect((await theirs.today()).blocks).toHaveLength(1);
    expect((await mine.today()).blocks).toHaveLength(0);
  });
});

describe("tasks", () => {
  const addTask = (s: Setup, projectId: string, name: string, doneAt: Date | null = null) =>
    s.run(async (tx) =>
      first(await tx.insert(tasks).values({ workspaceId: s.ws.id, projectId, name, doneAt }).returning()),
    );

  test("only the unfinished ones of each project are offered", async () => {
    const s = await setUp();
    const open = await addTask(s, s.ws.projectId, "Home page");
    await addTask(s, s.ws.projectId, "Logo", at(100));
    const [project] = await s.run((tx) => time.timeProjects(tx, s.member));
    expect(project?.tasks).toEqual([{ id: open.id, name: "Home page" }]);
  });

  test("time keeps its task until it is changed, or moves to another project", async () => {
    const s = await setUp();
    const task = await addTask(s, s.ws.projectId, "Home page");
    const other = await s.run(async (tx) =>
      first(
        await tx.insert(projects).values({ workspaceId: s.ws.id, clientId: s.ws.clientId, name: "Other" }).returning(),
      ),
    );
    const id = await s.run((tx) => time.addEntry(tx, s.member, { ...s.input, taskId: task.id }, at(700)));
    await s.run((tx) => time.changeEntry(tx, s.member, id, { ...s.input, note: "Again" }, at(700)));
    expect((await s.today()).blocks).toMatchObject([{ note: "Again", task: { name: "Home page" } }]);
    await s.run((tx) => time.changeEntry(tx, s.member, id, { ...s.input, projectId: other.id }, at(700)));
    expect((await s.today()).blocks).toMatchObject([{ projectName: "Other", task: null }]);
  });
});

describe("changing time", () => {
  test("a new length keeps the start, and stops at the next piece of time", async () => {
    const { member, input, run, today } = await setUp();
    const id = await run((tx) => time.addEntry(tx, member, input, at(700)));
    await run((tx) => time.addEntry(tx, member, { ...input, start: 630 }, at(700)));
    await run((tx) => time.changeLength(tx, member, id, 90, at(700)));
    expect((await today()).blocks[0]).toMatchObject({ start: 540, minutes: 90, note: "Work" });
    const over = run((tx) => time.changeLength(tx, member, id, 120, at(700)));
    expect(await refusal(over)).toMatch(/You already have/);
  });

  test("time moved to a project nobody pays for by the hour stops being billable", async () => {
    const { ws, member, input, run, today } = await setUp();
    const fixed = await run(async (tx) =>
      first(
        await tx
          .insert(projects)
          .values({ workspaceId: ws.id, clientId: ws.clientId, name: "Fixed", fixedCents: 500000, billable: false })
          .returning(),
      ),
    );
    const id = await run((tx) => time.addEntry(tx, member, input, at(700)));
    await run((tx) => time.changeEntry(tx, member, id, { ...input, projectId: fixed.id }, at(700)));
    expect((await today()).blocks).toMatchObject([{ billable: false }]);
    await run((tx) => time.changeEntry(tx, member, id, input, at(700)));
    expect((await today()).blocks).toMatchObject([{ billable: true }]);
  });

  test("a manager's change to someone's time is checked against that person's day", async () => {
    const { ws, member, input, run } = await setUp();
    const sam = await d.join(ws.id, "member");
    const theirs: Member = { ...member, userId: sam, role: "member", canManage: false };
    await run((tx) => time.addEntry(tx, member, input, at(700)));
    const id = await d.as(sam, (tx) => time.addEntry(tx, theirs, input, at(700)));
    await d.as(sam, (tx) => time.addEntry(tx, theirs, { ...input, start: 660 }, at(800)));
    await run((tx) => time.changeEntry(tx, member, id, { ...input, note: "Same hour as mine" }, at(800)));
    const over = run((tx) => time.changeEntry(tx, member, id, { ...input, minutes: 180 }, at(800)));
    expect(await refusal(over)).toMatch(/They already have/);
  });

  test("approved time doesn't change or go, not even for a manager", async () => {
    const { member, input, run } = await setUp();
    const id = await run((tx) => time.addEntry(tx, member, input, at(700)));
    await run((tx) => tx.update(timeEntries).set({ approvedAt: at(800), approvedBy: member.userId }));
    for (const change of [
      run((tx) => time.changeEntry(tx, member, id, { ...input, minutes: 30 }, at(900))),
      run((tx) => time.changeLength(tx, member, id, 30, at(900))),
      run((tx) => time.deleteEntry(tx, member, id)),
    ]) {
      expect(await refusal(change)).toMatch(/approved/);
    }
  });
});

describe("time sent twice", () => {
  test("is corrected when it was changed in between, and otherwise left alone", async () => {
    const { member, input, run, today } = await setUp();
    const id = crypto.randomUUID();
    const send = (minutes: number) => run((tx) => time.addOrCorrect(tx, member, { ...input, minutes }, at(1000), id));
    await send(60);
    await send(60);
    await send(180);
    expect((await today()).blocks).toMatchObject([{ id, minutes: 180 }]);
  });

  test("isn't corrected once it is approved, and says so", async () => {
    const { member, input, run } = await setUp();
    const id = crypto.randomUUID();
    const send = (minutes: number) => run((tx) => time.addOrCorrect(tx, member, { ...input, minutes }, at(1000), id));
    await send(60);
    await run((tx) => tx.update(timeEntries).set({ approvedAt: at(700), approvedBy: member.userId }));
    await send(60);
    expect(await refusal(send(180))).toMatch(/approved/);
  });
});
