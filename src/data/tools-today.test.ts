import { expect, test } from "vitest";
import { atWork, ME } from "@test/at-work";
import { activity, calendars, folders } from "./schema";
import { meetingsLeft, sessionsToday } from "./tools-today";

const NOW = new Date("2026-12-09T13:00:00Z");

async function seen() {
  const { run } = await atWork();
  const [web, api] = await run((tx) =>
    tx
      .insert(folders)
      .values([
        { path: "/work/web", name: "web" },
        { path: "/work/api", name: "api" },
      ])
      .returning(),
  );
  const [work] = await run((tx) =>
    tx.insert(calendars).values({ name: "Work", address: "https://a.example/b" }).returning(),
  );
  let count = 0;
  const add = (values: Partial<typeof activity.$inferInsert> & { happenedAt: Date }) =>
    run(async (tx) => {
      await tx.insert(activity).values({ source: "claude_code", externalId: `s-${++count}`, title: "", ...values });
    });
  return { run, web: web!.id, api: api!.id, work: work!.id, add };
}

const at = (time: string, day = "2026-12-09") => new Date(`${day}T${time}:00Z`);

test("a session is work in one folder with no long quiet in it, and only today's count", async () => {
  const { run, web, api, add } = await seen();
  await add({ folderId: web, happenedAt: at("23:50", "2026-12-08") });
  await add({ folderId: web, happenedAt: at("09:00") });
  await add({ folderId: api, happenedAt: at("09:30") });
  await add({ folderId: web, happenedAt: at("10:30") });
  await add({ folderId: web, happenedAt: at("12:01") });
  expect(await run((tx) => sessionsToday(tx, ME, NOW))).toEqual(["web", "api", "web"]);
});

test("a meeting is left until it is over, and tomorrow's don't count", async () => {
  const { run, work, add } = await seen();
  const meeting = (happenedAt: Date, endedAt: Date) =>
    add({ source: "calendar", calendarId: work, happenedAt, endedAt });
  await meeting(at("09:00"), at("10:00"));
  await meeting(at("12:30"), at("13:30"));
  await meeting(at("15:00"), at("16:00"));
  await meeting(at("09:00", "2026-12-10"), at("10:00", "2026-12-10"));
  expect([...(await run((tx) => meetingsLeft(tx, ME, NOW)))]).toEqual([[work, 2]]);
});
