import { asc, eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { atWork, ME, only, toldWhy } from "@test/at-work";
import { activity, calendars, clients, folders, projects, suggestions, timeEntries } from "./schema";
import { suggestDay } from "./suggest";
import { acceptSuggestion } from "./time";
import { addCalendar, addFolder, assignFolder, removeCalendar, removeFolder, toolsList } from "./tools";

const NOW = new Date("2026-12-09T20:00:00Z");
const ADDRESS = "https://calendar.example/private-key/basic.ics";

/** A business with one folder that nobody has said anything about, and ways to see things in it. */
async function connected() {
  const work = await atWork();
  const { run } = work;
  const folderId = await run((tx) => addFolder(tx, { path: "/work/menu-board", name: "menu-board" }));
  let count = 0;
  const commit = (at: string, inFolder = folderId) =>
    run(async (tx) => {
      await tx.insert(activity).values({
        source: "commits",
        externalId: `hash-${++count}`,
        happenedAt: new Date(at),
        title: "Prices by size",
        folderId: inFolder,
      });
      await suggestDay(tx, ME, at.slice(0, 10), NOW);
    });
  const assign = (to: Parameters<typeof assignFolder>[3], id = folderId) =>
    run((tx) => assignFolder(tx, ME, id, to, NOW));
  const folder = () => run(async (tx) => only(await tx.select().from(folders).where(eq(folders.id, folderId))));
  const drafts = () => run((tx) => tx.select().from(suggestions).orderBy(asc(suggestions.startedAt)));
  const projectsOf = (clientId: string) =>
    run((tx) => tx.select().from(projects).where(eq(projects.clientId, clientId)).orderBy(asc(projects.name)));
  const newClient = (name: string) => run(async (tx) => only(await tx.insert(clients).values({ name }).returning()).id);
  return { ...work, folderId, commit, assign, folder, drafts, projectsOf, newClient };
}

describe("folders", () => {
  test("a folder added twice is there once", async () => {
    const { run, folderId } = await connected();
    const again = await run((tx) => addFolder(tx, { path: "/work/menu-board", name: "menu-board" }));
    expect(again).toBe(folderId);
    expect(await run((tx) => tx.select().from(folders))).toHaveLength(1);
  });

  test("a client with one open project means that project", async () => {
    const { assign, folder, clientId, projectId } = await connected();
    await assign({ clientId });
    expect((await folder()).projectId).toBe(projectId);
  });

  test("a client with no open project gets one named after the folder", async () => {
    const { assign, folder, newClient, projectsOf } = await connected();
    const northline = await newClient("Northline");
    await assign({ clientId: northline });
    const made = only(await projectsOf(northline));
    expect(made.name).toBe("menu-board");
    expect((await folder()).projectId).toBe(made.id);
  });

  test("a client with several open projects has to be told which", async () => {
    const { run, assign, clientId } = await connected();
    await run((tx) => tx.insert(projects).values({ clientId, name: "Second" }));
    expect(await toldWhy(assign({ clientId }))).toBe("Choose which of their projects it is for.");
  });

  test("assigning moves what was seen there and suggests its days again", async () => {
    const { run, commit, assign, drafts, projectId } = await connected();
    await commit("2026-12-08T10:00:00Z");
    await commit("2026-12-09T10:00:00Z");
    await assign({ projectId });
    expect((await drafts()).map((draft) => draft.projectId)).toEqual([projectId, projectId]);
    expect((await run((tx) => tx.select().from(activity))).map((row) => row.projectId)).toEqual([projectId, projectId]);
  });

  test("a folder that is not for a client suggests nothing, until it is for one again", async () => {
    const { commit, assign, drafts, folder, projectId } = await connected();
    await commit("2026-12-09T10:00:00Z");
    await assign("none");
    expect(await folder()).toMatchObject({ projectId: null, notForAClient: true });
    expect(await drafts()).toEqual([]);
    await assign({ projectId });
    expect(await folder()).toMatchObject({ projectId, notForAClient: false });
    expect(await drafts()).toHaveLength(1);
    await assign(null);
    expect(await folder()).toMatchObject({ projectId: null, notForAClient: false });
    expect((await drafts()).map((draft) => draft.projectId)).toEqual([null]);
  });

  test("time already added stays, when the folder is moved and when it is removed", async () => {
    const { run, commit, assign, drafts, folderId, projectId } = await connected();
    await commit("2026-12-08T10:00:00Z");
    await commit("2026-12-09T10:00:00Z");
    await assign({ projectId });
    const [first] = await drafts();
    await run((tx) => acceptSuggestion(tx, ME, first?.id ?? "", NOW));
    await assign("none");
    await run((tx) => removeFolder(tx, ME, folderId, NOW));
    expect(only(await run((tx) => tx.select().from(timeEntries))).projectId).toBe(projectId);
    expect((await drafts()).map((draft) => draft.decision)).toEqual(["accepted"]);
    expect(await run((tx) => tx.select().from(folders))).toEqual([]);
    expect(await run((tx) => tx.select().from(activity))).toEqual([]);
  });

  test("a folder that has gone can't be assigned", async () => {
    const { run, assign, folderId } = await connected();
    await run((tx) => removeFolder(tx, ME, folderId, NOW));
    expect(await toldWhy(assign("none"))).toBe("That folder isn't there any more.");
  });
});

describe("calendars", () => {
  const add = (run: Awaited<ReturnType<typeof atWork>>["run"], address: string, name = "Work") =>
    run((tx) => addCalendar(tx, { name, address }));

  test.each(["webcal", "WebCal", "webcals"])("a %s address is kept as https", async (scheme) => {
    const { run } = await atWork();
    await add(run, `  ${scheme}://calendar.example/private-key/basic.ics `);
    expect(only(await run((tx) => tx.select().from(calendars))).address).toBe(ADDRESS);
  });

  test.each([
    "http://calendar.example/a.ics",
    "calendar.example/a.ics",
    "https:calendar.example",
    "https://",
    "https://calendar.example/a b.ics",
    "file:///etc/passwd",
    "",
  ])("%j is not a whole calendar address", async (address) => {
    const { run } = await atWork();
    expect(await toldWhy(add(run, address))).toBe("Paste the whole address, starting with https:// or webcal://.");
  });

  test("a calendar needs a name, and is added once", async () => {
    const { run } = await atWork();
    expect(await toldWhy(add(run, ADDRESS, "  "))).toBe("Give the calendar a name.");
    await add(run, ADDRESS);
    expect(await toldWhy(add(run, ADDRESS))).toBe("You already added that calendar.");
  });

  test("removing a calendar takes its meetings and what nobody decided on", async () => {
    const { run, projectId } = await atWork();
    const id = await add(run, ADDRESS);
    await run(async (tx) => {
      for (const hour of ["09", "11"]) {
        await tx.insert(activity).values({
          source: "calendar",
          externalId: `${id}/${hour}`,
          happenedAt: new Date(`2026-12-09T${hour}:00:00Z`),
          endedAt: new Date(`2026-12-09T${hour}:30:00Z`),
          title: "Call with Harbor",
          calendarId: id,
          projectId,
        });
      }
      await suggestDay(tx, ME, "2026-12-09", NOW);
    });
    const [first] = await run((tx) => tx.select().from(suggestions).orderBy(asc(suggestions.startedAt)));
    await run((tx) => acceptSuggestion(tx, ME, first?.id ?? "", NOW));
    await run((tx) => removeCalendar(tx, ME, id, NOW));
    expect(await run((tx) => tx.select().from(activity))).toEqual([]);
    expect((await run((tx) => tx.select().from(suggestions))).map((row) => row.decision)).toEqual(["accepted"]);
  });
});

describe("the lists for the page", () => {
  test("say what each folder has, with commits waiting for a client", async () => {
    const { run, commit, assign, folderId, clientId, projectId } = await connected();
    const booking = await run((tx) => addFolder(tx, { path: "/work/booking", name: "booking" }));
    await assign({ projectId }, booking);
    await commit("2026-12-08T10:00:00Z");
    await commit("2026-12-09T12:18:00Z");
    await commit("2026-12-07T09:00:00Z", booking);
    const list = await run((tx) => toolsList(tx, { ...ME, timezone: "America/New_York" }, NOW));
    expect(list.today).toBe("2026-12-09");
    expect(list.folders).toMatchObject([
      { id: booking, name: "booking", projectId, clientId, waiting: 0, lastCommit: { date: "2026-12-07" } },
      {
        id: folderId,
        path: "/work/menu-board",
        projectId: null,
        clientId: null,
        notForAClient: false,
        waiting: 2,
        lastCommit: { date: "2026-12-09", minute: 7 * 60 + 18 },
      },
    ]);
    await assign("none");
    expect((await run((tx) => toolsList(tx, ME, NOW))).folders[1]?.waiting).toBe(0);
  });

  test("never hold a calendar's address", async () => {
    const { run } = await atWork();
    const id = await run((tx) => addCalendar(tx, { name: "Work", address: ADDRESS }));
    const list = await run((tx) => toolsList(tx, ME, NOW));
    expect(list.calendars).toEqual([{ id, name: "Work", readAt: null, problem: "" }]);
    expect(JSON.stringify(list)).not.toContain("private-key");
  });
});
