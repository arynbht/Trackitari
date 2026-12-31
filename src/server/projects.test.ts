import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { first, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { billedTime, invoices, repos, timeEntries } from "@/db/schema";
import { messageFrom } from "./action";
import type { Member } from "./member";
import {
  clientOf,
  linkRepo,
  projectForm,
  projectsOf,
  saveProject,
  setProjectArchived,
  unlinkRepo,
  type ProjectInput,
} from "./projects";
import { openProjects } from "./time";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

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
    timezone: "UTC",
  };
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const list = () => run((tx) => projectsOf(tx, member, ws.clientId));
  const save = (values: Partial<ProjectInput> = {}) =>
    run((tx) =>
      saveProject(tx, member, {
        id: null,
        clientId: ws.clientId,
        name: "Website",
        rateCents: null,
        budgetMinutes: null,
        billable: true,
        ...values,
      }),
    );
  const hour = (values: Partial<typeof timeEntries.$inferInsert> = {}) =>
    run((tx) =>
      tx
        .insert(timeEntries)
        .values({
          workspaceId: ws.id,
          userId: ws.owner,
          projectId: ws.projectId,
          workDate: "2026-12-09",
          minutes: 60,
          ...values,
        })
        .returning()
        .then(first),
    );
  return { ws, member, run, list, save, hour };
}

async function refused(work: Promise<unknown>): Promise<string | null> {
  try {
    await work;
  } catch (error) {
    return messageFrom(error);
  }
  throw new Error("Expected a refusal, and it saved.");
}

/** Someone who is only a member, once honest and once with an app that wrongly trusts them. */
async function memberOf({ ws, member }: Awaited<ReturnType<typeof setUp>>) {
  const userId = await d.join(ws.id, "member");
  const honest: Member = { ...member, userId, role: "member", canManage: false };
  const forged: Member = { ...member, userId };
  return { userId, honest, forged };
}

describe("a client's projects", () => {
  test("each says what was logged, what is left to bill, its rate, budget and repositories", async () => {
    const { ws, member, run, list, save, hour } = await setUp();
    await save({ name: "Admin", rateCents: 9000, budgetMinutes: 600, billable: false });
    await hour();
    await hour({ minutes: 30 });
    await hour({ billable: false });
    await hour({ minutes: null, startedAt: new Date("2026-12-09T09:00:00Z") });
    const billed = await hour();
    await run(async (tx) => {
      const invoice = first(
        await tx
          .insert(invoices)
          .values({ workspaceId: ws.id, clientId: ws.clientId, issueDate: "2026-01-01", dueDate: "2099-01-01" })
          .returning(),
      );
      await tx.insert(billedTime).values({ workspaceId: ws.id, invoiceId: invoice.id, timeEntryId: billed.id });
      await linkRepo(tx, member, ws.projectId, "pike/web");
      await linkRepo(tx, member, ws.projectId, "pike/api");
    });

    expect(await list()).toMatchObject([
      {
        name: "Admin",
        minutes: 0,
        budgetMinutes: 600,
        unbilledCents: 0,
        rateCents: 9000,
        billable: false,
        repos: [],
        archived: false,
      },
      {
        id: ws.projectId,
        name: "Project",
        minutes: 210,
        budgetMinutes: null,
        unbilledCents: 15000,
        rateCents: null,
        billable: true,
        repos: ["pike/api", "pike/web"],
        archived: false,
      },
    ]);
  });

  test("a member sees no amount waiting to be billed", async () => {
    const setup = await setUp();
    const { userId, honest } = await memberOf(setup);
    const rows = await d.as(userId, (tx) => projectsOf(tx, honest, setup.ws.clientId));
    expect(rows).toMatchObject([{ name: "Project", unbilledCents: null }]);
  });

  test("another workspace's client is not there, and neither is a made-up address", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    const find = (id: string) => mine.run((tx) => clientOf(tx, mine.member, id));
    expect(await find(mine.ws.clientId)).toMatchObject({ id: mine.ws.clientId, color: "sun", rateCents: 10000 });
    expect(await find(theirs.ws.clientId)).toBeNull();
    expect(await find("not-a-client")).toBeNull();
    expect(await mine.run((tx) => projectsOf(tx, mine.member, theirs.ws.clientId))).toEqual([]);
  });
});

describe("saving a project", () => {
  test("adds one, then changes its name, rate, budget and whether it is billed", async () => {
    const { list, save } = await setUp();
    const id = await save({ rateCents: 13000, budgetMinutes: 2400 });
    expect(await list()).toMatchObject([{ name: "Project" }, { id, rateCents: 13000, budgetMinutes: 2400 }]);
    await save({ id, name: "Shop", rateCents: null, budgetMinutes: 90, billable: false });
    expect(await list()).toMatchObject([
      { name: "Project" },
      { id, name: "Shop", rateCents: null, budgetMinutes: 90, billable: false },
    ]);
  });

  test("a new rate leaves time already logged at the old one", async () => {
    const { ws, run, save, hour } = await setUp();
    const before = await hour();
    await save({ id: ws.projectId, name: "Project", rateCents: 20000 });
    const after = await hour();
    const [kept] = await run((tx) => tx.select().from(timeEntries).where(eq(timeEntries.id, before.id)));
    expect(kept?.rateCents).toBe(10000);
    expect(after.rateCents).toBe(20000);
  });

  test("two projects of one client can't share a name, however it is capitalised", async () => {
    const { save } = await setUp();
    expect(await refused(save({ name: "project" }))).toBe("This client already has a project called Project.");
  });

  test("another workspace's project can't be changed or given to my client", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    expect(await refused(mine.save({ id: theirs.ws.projectId }))).toBeTruthy();
    expect(await refused(mine.save({ clientId: theirs.ws.clientId }))).toBeTruthy();
    expect(await theirs.list()).toMatchObject([{ name: "Project" }]);
    expect(await theirs.list()).toHaveLength(1);
  });

  test("a member can't add, change or archive a project, whatever the app believes about them", async () => {
    const setup = await setUp();
    const { ws, list } = setup;
    const { userId, honest, forged } = await memberOf(setup);
    const before = await list();
    for (const who of [honest, forged]) {
      for (const id of [null, ws.projectId]) {
        const input = { id, clientId: ws.clientId, name: "Mine", rateCents: 1, budgetMinutes: null, billable: true };
        expect(await refused(d.as(userId, (tx) => saveProject(tx, who, input)))).toBeTruthy();
      }
      expect(await refused(d.as(userId, (tx) => setProjectArchived(tx, who, ws.projectId, true)))).toBeTruthy();
    }
    expect(await list()).toEqual(before);
  });

  test("an archived project leaves the time picker, and comes back when undone", async () => {
    const { ws, member, run, list } = await setUp();
    const picker = () => run((tx) => openProjects(tx, member));
    await run((tx) => setProjectArchived(tx, member, ws.projectId, true));
    expect(await picker()).toEqual([]);
    expect(await list()).toMatchObject([{ archived: true }]);
    await run((tx) => setProjectArchived(tx, member, ws.projectId, false));
    expect(await picker()).toMatchObject([{ id: ws.projectId }]);
    expect(await list()).toMatchObject([{ archived: false }]);
  });
});

describe("the project form", () => {
  const typed = {
    id: null,
    clientId: "3f8d9a52-2f3b-4f0e-9c59-0d6f1f7a2b11",
    name: " Website ",
    rate: "",
    budgetHours: "",
    billable: true,
  };
  const read = (values: Partial<typeof typed>) => projectForm.safeParse({ ...typed, ...values });
  const why = (values: Partial<typeof typed>) => read(values).error?.issues[0]?.message;

  test("reads a rate as cents and hours as minutes, and empty as none", () => {
    expect(read({}).data).toMatchObject({ name: "Website", rateCents: null, budgetMinutes: null });
    expect(read({ rate: "95.50", budgetHours: "12.5" }).data).toMatchObject({ rateCents: 9550, budgetMinutes: 750 });
    expect(read({ budgetHours: "1,200" }).data).toMatchObject({ budgetMinutes: 72000 });
  });

  test("says in plain words what is wrong", () => {
    expect(why({ name: " " })).toBe("Enter the project's name.");
    expect(why({ rate: "a lot" })).toBe("Enter the hourly rate as an amount, such as 120 or 95.50.");
    for (const budgetHours of ["0", "-3", "40:00", "soon", "0.001"]) {
      expect(why({ budgetHours })).toBe("Enter the budget as a number of hours, such as 40 or 12.5.");
    }
  });
});

describe("linking a repository", () => {
  test("takes owner/name or a github.com address", async () => {
    const { ws, member, run, list } = await setUp();
    const typed = [
      " pike/a.site ",
      "https://github.com/pike/b",
      "github.com/pike/c/",
      "https://www.github.com/pike/d.git",
      "git@github.com:pike/e.git",
    ];
    await run(async (tx) => {
      for (const text of typed) await linkRepo(tx, member, ws.projectId, text);
    });
    expect((await list())[0]?.repos).toEqual(["pike/a.site", "pike/b", "pike/c", "pike/d", "pike/e"]);
  });

  test.each([
    "",
    "pike",
    "pike/",
    "pike/a b",
    "pike/..",
    "pike/web/tree/main",
    "gitlab.com/pike",
    "https://gitlab.com/pike/web",
    "https://github.com/pike",
    "https://github.com.example.com/pike/web",
  ])("refuses %j", async (text) => {
    const { ws, member, run, list } = await setUp();
    const link = run((tx) => linkRepo(tx, member, ws.projectId, text));
    expect(await refused(link)).toBe('Enter the repository as "owner/name" or its github.com address.');
    expect((await list())[0]?.repos).toEqual([]);
  });

  test("a repository is on one project only, however it is capitalised", async () => {
    const { ws, member, run, list, save } = await setUp();
    const other = await save();
    await run((tx) => linkRepo(tx, member, ws.projectId, "Pike/Web"));
    await run((tx) => linkRepo(tx, member, ws.projectId, "pike/web"));
    const again = run((tx) => linkRepo(tx, member, other, "pike/web"));
    expect(await refused(again)).toBe("Pike/Web is already linked to Project for Test workspace client.");
    expect((await list()).map((p) => p.repos)).toEqual([["Pike/Web"], []]);
  });

  test("unlinking takes it off, and it can then go elsewhere", async () => {
    const { ws, member, run, list, save } = await setUp();
    const other = await save();
    await run((tx) => linkRepo(tx, member, ws.projectId, "pike/web"));
    await run((tx) => unlinkRepo(tx, member, ws.projectId, "https://github.com/Pike/Web"));
    await run((tx) => linkRepo(tx, member, other, "pike/web"));
    expect((await list()).map((p) => p.repos)).toEqual([[], ["pike/web"]]);
  });

  test("not to another workspace's project, and not by a member", async () => {
    const setup = await setUp();
    const theirs = await setUp();
    const { ws, member, run } = setup;
    const { userId, honest, forged } = await memberOf(setup);
    expect(await refused(run((tx) => linkRepo(tx, member, theirs.ws.projectId, "pike/web")))).toBeTruthy();
    await run((tx) => linkRepo(tx, member, ws.projectId, "pike/web"));
    for (const who of [honest, forged]) {
      expect(await refused(d.as(userId, (tx) => linkRepo(tx, who, ws.projectId, "pike/more")))).toBeTruthy();
    }
    expect(await refused(d.as(userId, (tx) => unlinkRepo(tx, honest, ws.projectId, "pike/web")))).toBeTruthy();
    await d.as(userId, (tx) => unlinkRepo(tx, forged, ws.projectId, "pike/web"));
    const linked = await run((tx) => tx.select().from(repos).where(eq(repos.workspaceId, ws.id)));
    expect(linked).toMatchObject([{ fullName: "pike/web" }]);
  });
});
