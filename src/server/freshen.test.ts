import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { ownerOf, testDatabase } from "@test/database";
import { calendarFeeds } from "@/db/schema";
import type * as client from "@/db/client";
import { freshen } from "./freshen";

let d: Awaited<ReturnType<typeof testDatabase>>;
vi.mock("@/db/client", async (original) => ({
  ...(await original<typeof client>()),
  asService: (work: Parameters<typeof d.asServer>[0]) => d.asServer(work),
}));
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

test("a calendar that can't be read is left alone for a while, not tried on every visit", async () => {
  const noise = vi.spyOn(console, "error").mockImplementation(() => {});
  const download = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("down"));
  const ws = await d.workspace();
  const member = ownerOf(ws);
  const url = "https://calendar.google.com/calendar/ical/x/basic.ics";
  await d.as(ws.owner, (tx) => tx.insert(calendarFeeds).values({ workspaceId: ws.id, userId: ws.owner, url }));
  const visit = (time: string) => freshen(member, new Date(`2026-12-09T${time}Z`));

  await Promise.all([visit("10:00:00"), visit("10:00:00")]);
  await visit("10:14:00");
  expect(download).toHaveBeenCalledTimes(1);
  await visit("10:16:00");
  expect(download).toHaveBeenCalledTimes(2);

  const mine = and(eq(calendarFeeds.workspaceId, ws.id), eq(calendarFeeds.userId, ws.owner));
  const [feed] = await d.as(ws.owner, (tx) => tx.select().from(calendarFeeds).where(mine));
  expect(feed).toMatchObject({ lastSyncedAt: null, problem: expect.stringContaining("couldn't be read") });
  download.mockRestore();
  noise.mockRestore();
});
