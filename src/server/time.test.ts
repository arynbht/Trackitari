import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { first, refusal, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { suggestions, timeEntries } from "@/db/schema";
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
