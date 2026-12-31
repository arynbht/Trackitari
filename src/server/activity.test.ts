import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { first, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { activityEvents, repos, suggestions, timeEntries } from "@/db/schema";
import { instantAt, minuteOfDay } from "@/domain/time";
import { recordEvents, suggestDay } from "./activity";
import type { Member } from "./member";
import * as time from "./time";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const DAY = "2026-12-09";
const TZ = "America/New_York";
const at = (minutes: number, date = DAY) => instantAt(date, minutes, TZ);
const NOW = at(1000);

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
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  await run((tx) =>
    tx.insert(repos).values({ workspaceId: ws.id, projectId: ws.projectId, fullName: "pike/harbor-booking" }),
  );
  const commit = (minute: number, title = `Work at ${minute}`, date = DAY) => ({
    workspaceId: ws.id,
    userId: ws.owner,
    projectId: ws.projectId,
    source: "github" as const,
    externalId: `${date}-${minute}`,
    happenedAt: at(minute, date),
    title,
  });
  const send = (...events: ReturnType<typeof commit>[]) => run((tx) => recordEvents(tx, events));
  const suggest = () => run((tx) => suggestDay(tx, member, DAY, NOW));
  const drafts = async () => {
    const rows = await run((tx) =>
      tx.select().from(suggestions).where(eq(suggestions.userId, ws.owner)).orderBy(suggestions.startedAt),
    );
    return rows.map((row) => ({
      ...row,
      start: minuteOfDay(row.startedAt, TZ),
      end: minuteOfDay(row.endedAt, TZ),
    }));
  };
  return { ws, member, run, commit, send, suggest, drafts };
}

describe("saving what happened", () => {
  test("an event sent twice is saved once", async () => {
    const { run, commit, send } = await setUp();
    await send(commit(600), commit(600));
    await send(commit(600), commit(620));
    await send();
    expect(await run((tx) => tx.select().from(activityEvents))).toHaveLength(2);
  });

  test("a very long commit title doesn't lose the whole delivery", async () => {
    const { run, commit, send } = await setUp();
    await send(commit(600, "x".repeat(600)), commit(620));
    expect(await run((tx) => tx.select().from(activityEvents))).toHaveLength(2);
  });
});

describe("suggesting a day", () => {
  test("commits become a draft in the person's own day, and no time is logged", async () => {
    const { run, commit, send, suggest, drafts } = await setUp();
    await send(commit(600, "feat(x): Hold a slot"), commit(640, "Release it"), commit(700, "Yesterday", "2026-12-08"));
    await suggest();
    expect(await drafts()).toMatchObject([
      {
        workDate: DAY,
        start: 570,
        end: 640,
        note: "Hold a slot, Release it",
        source: "github",
        sourceLabel: "2 commits to harbor-booking",
        decision: null,
      },
    ]);
    expect(await run((tx) => tx.select().from(timeEntries))).toEqual([]);
  });

  test("late evening commits belong to the day the person made them", async () => {
    const { commit, send, suggest, drafts } = await setUp();
    await send(commit(23 * 60 + 30));
    await suggest();
    expect(await drafts()).toMatchObject([{ workDate: DAY, start: 1380, end: 1410 }]);
  });

  test("time already logged or on the running timer isn't suggested again", async () => {
    const { ws, member, run, commit, send, suggest, drafts } = await setUp();
    const logged = { projectId: ws.projectId, date: DAY, start: 540, minutes: 60, note: "Call" };
    await run((tx) => time.addEntry(tx, member, logged, NOW));
    await run((tx) => time.startTimer(tx, member, ws.projectId, "", at(660)));
    await send(commit(620), commit(700));
    await suggest();
    expect(await drafts()).toMatchObject([{ start: 600, end: 660 }]);
  });

  test("time logged past midnight isn't suggested again the next morning", async () => {
    const { ws, member, run, commit, send, suggest, drafts } = await setUp();
    const late = { projectId: ws.projectId, date: "2026-12-08", start: 23 * 60, minutes: 90, note: "Late" };
    await run((tx) => time.addEntry(tx, member, late, NOW));
    await send(commit(50));
    await suggest();
    expect(await drafts()).toMatchObject([{ start: 30, end: 50 }]);
  });

  test("doing it again replaces the undecided drafts with fresh ones", async () => {
    const { commit, send, suggest, drafts } = await setUp();
    await send(commit(600));
    await suggest();
    await send(commit(650));
    await suggest();
    await suggest();
    expect(await drafts()).toMatchObject([{ start: 570, end: 650, sourceLabel: "2 commits to harbor-booking" }]);
  });

  test("a dismissed stretch doesn't come back, and later work is still suggested", async () => {
    const { member, run, commit, send, suggest, drafts } = await setUp();
    await send(commit(600));
    await suggest();
    const id = first(await drafts()).id;
    await run((tx) => time.dismissSuggestion(tx, member, id, NOW));
    await send(commit(600));
    await suggest();
    expect(await drafts()).toMatchObject([{ id, decision: "dismissed" }]);
    await send(commit(650));
    await suggest();
    expect(await drafts()).toMatchObject([
      { id, decision: "dismissed" },
      { start: 600, end: 650, decision: null },
    ]);
  });

  test("an accepted draft is left alone, even after its time is deleted", async () => {
    const { member, run, commit, send, suggest, drafts } = await setUp();
    await send(commit(600));
    await suggest();
    const id = first(await drafts()).id;
    await run((tx) => time.acceptSuggestion(tx, member, id, NOW));
    await suggest();
    expect(await drafts()).toMatchObject([{ id, decision: "accepted" }]);
    await run((tx) => tx.delete(timeEntries));
    await suggest();
    expect(await drafts()).toMatchObject([{ id, decision: "accepted" }]);
  });

  test("another day's drafts and a teammate's drafts are left alone", async () => {
    const { ws, member, run, commit, send, suggest } = await setUp();
    await send(commit(600, "Earlier", "2026-12-08"), commit(600));
    await run((tx) => suggestDay(tx, member, "2026-12-08", NOW));
    await suggest();
    const mate = await d.join(ws.id, "member");
    const theirs = { ...member, userId: mate, role: "member" as const, canManage: false };
    await d.as(mate, (tx) => suggestDay(tx, theirs, DAY, NOW));
    expect(await run((tx) => tx.select().from(suggestions))).toHaveLength(2);
  });
});
