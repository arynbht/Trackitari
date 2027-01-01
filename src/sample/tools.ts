import { eq } from "drizzle-orm";
import type { Tx } from "@/data/db";
import * as t from "@/data/schema";
import { instantAt } from "@/domain/time";

const READ_AT = instantAt("2026-12-09", 13 * 60 + 43, "America/New_York");
const at = (name: string) => `C:\\Users\\pike\\Projects\\${name}`;

/** Signs of two Claude Code sessions, in minutes after midnight. */
const SESSIONS = [545, 581, 714, 741];

/** Three project folders, one of them still without a client, and one calendar. */
export async function fillTools(tx: Tx, project: (key: "booking" | "dispatch") => string): Promise<void> {
  const names = ["harbor-booking", "northline-app", "menu-board"];
  const projectIds = [project("booking"), project("dispatch"), null];
  const rows = names.map((name, i) => ({ path: at(name), name, projectId: projectIds[i], readAt: READ_AT }));
  const folders = await tx.insert(t.folders).values(rows).returning({ id: t.folders.id, name: t.folders.name });
  const menuBoard = folders.find(({ name }) => name === "menu-board")?.id;
  const titles = ["Menu on one page", "Prices by size", "Hide what is sold out"];
  await tx.insert(t.activity).values(
    titles.map((title, i) => ({
      folderId: menuBoard,
      source: "commits" as const,
      externalId: `sample-menu-${i}`,
      happenedAt: instantAt("2026-12-06", 1000 + i * 25, "America/New_York"),
      title,
    })),
  );
  const booking = folders.find(({ name }) => name === "harbor-booking")?.id;
  await tx.insert(t.activity).values(
    SESSIONS.map((minute) => ({
      folderId: booking,
      projectId: project("booking"),
      source: "claude_code" as const,
      externalId: `sample-session-${minute}`,
      title: "",
      happenedAt: instantAt("2026-12-09", minute, "America/New_York"),
    })),
  );
  const [calendar] = await tx
    .insert(t.calendars)
    .values({
      name: "Work calendar",
      address: "https://calendar.google.com/calendar/ical/made-up/basic.ics",
      readAt: READ_AT,
    })
    .returning({ id: t.calendars.id });
  await tx.update(t.activity).set({ calendarId: calendar?.id }).where(eq(t.activity.source, "calendar"));
}
