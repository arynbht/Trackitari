import { inspect } from "node:util";
import { asc, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { first, ownerOf, refusal, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { automationRuns, automations, clients, expenses, projects, timeEntries } from "@/db/schema";
import { messageFrom } from "./action";
import * as a from "./automations";
import { draftInvoice, sendInvoice, voidInvoice } from "./invoices";
import type { Member } from "./member";
import { recordPayment } from "./payments";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());
afterEach(() => {
  vi.restoreAllMocks();
});

/** Invoices sent now are due on 2027-01-08. */
const NOW = new Date("2026-12-09T15:00:00Z");
const WEEK_LATE = new Date("2027-01-15T12:00:00Z");
const NOT_ALLOWED = "Only an owner or a manager can change automations.";

const rule = (trigger: string, field: string, value: number, action = "notify_me"): a.AutomationInput => {
  const conditions = [{ field, is: "at_least", value }];
  return { id: null, name: "A rule", trigger, conditions, action, dailyLimit: 20 };
};
const LATE = rule("invoice.overdue", "days_late", 7, "email_reminder");
const BUDGET = rule("project.budget", "percent_used", 80);
const UNBILLED = rule("client.unbilled", "cents", 20000, "draft_invoice");
const TIMER = rule("timer.running", "hours", 8);

async function refused(work: Promise<unknown>): Promise<string | null> {
  try {
    await work;
  } catch (error) {
    return messageFrom(error);
  }
  throw new Error("Expected a refusal, and it went through.");
}

async function setUp() {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const ids = { workspaceId: ws.id, userId: ws.owner, projectId: ws.projectId };

  const save = (input: a.AutomationInput, who: Member = owner) =>
    d.as(who.userId, (tx) => a.saveAutomation(tx, who, input));
  const all = () => run((tx) => tx.select().from(automations));
  const stored = async (id: string) => first((await all()).filter((row) => row.id === id));
  const added = async (input: a.AutomationInput) => stored(await save(input));
  const matches = (automation: a.AutomationInput | Awaited<ReturnType<typeof stored>>, now = NOW) =>
    run((tx) => a.subjectsOf(tx, ws.id, automation, now));
  const runs = () => run((tx) => tx.select().from(automationRuns).orderBy(asc(automationRuns.ranAt)));

  const entry = (values: Partial<typeof timeEntries.$inferInsert>) =>
    run(async (tx) => {
      const row = { ...ids, workDate: "2026-12-08", ...values };
      return first(await tx.insert(timeEntries).values(row).returning());
    });
  const log = (minutes: number) => entry({ minutes });
  const startTimer = (startedAt: string) => entry({ startedAt: new Date(startedAt) });
  const changeProject = (change: Partial<typeof projects.$inferInsert>) =>
    run((tx) => tx.update(projects).set(change).where(eq(projects.id, ws.projectId)));
  /** One hour, $100, sent. */
  const invoice = async () => {
    await log(60);
    return run(async (tx) => {
      const id = await draftInvoice(tx, owner, ws.clientId, NOW);
      await sendInvoice(tx, owner, id, NOW);
      return id;
    });
  };
  const join = async (role: "manager" | "member"): Promise<Member> => {
    const userId = await d.join(ws.id, role);
    return { ...owner, userId, role, canManage: role === "manager" };
  };

  const data = { ws, ids, owner, run, join };
  return { ...data, save, all, stored, added, matches, runs, entry, log, startTimer, changeProject, invoice };
}

describe("what matches right now", () => {
  test("an invoice as late as the rule says, and not a day sooner", async () => {
    const { ws, matches, invoice } = await setUp();
    const invoiceId = await invoice();
    const { clientId } = ws;
    const label = "INV-0001 for Test workspace client, $100 due, 7 days late";

    expect(await matches(LATE, new Date("2027-01-14T12:00:00Z"))).toEqual([]);
    expect(await matches(LATE, WEEK_LATE)).toEqual([
      { key: `invoice:${invoiceId}:7:email_reminder`, label, invoiceId, clientId },
    ]);
  });

  test("never a draft, a paid or a void invoice", async () => {
    const { ws, owner, run, matches, log, invoice } = await setUp();
    const payment = { amountCents: 10000, method: "bank" as const, receivedOn: "2026-12-09", note: "" };
    const paid = await invoice();
    await run((tx) => recordPayment(tx, owner, paid, payment, NOW));
    const voided = await invoice();
    await run((tx) => voidInvoice(tx, owner, voided, "Wrong", NOW));
    await log(60);
    await run((tx) => draftInvoice(tx, owner, ws.clientId, NOW));

    expect(await matches(LATE, WEEK_LATE)).toEqual([]);
  });

  test("a project that has used that much of its budget, but not an archived one", async () => {
    const { ws, matches, log, changeProject } = await setUp();
    const { projectId, clientId } = ws;
    const label = "Project for Test workspace client, 8:00 of 10:00 hours used";
    await changeProject({ budgetMinutes: 600 });
    await log(479);
    expect(await matches(BUDGET)).toEqual([]);

    await log(1);
    expect(await matches(BUDGET)).toEqual([{ key: `project:${projectId}:80:notify_me`, label, projectId, clientId }]);

    await changeProject({ archivedAt: NOW });
    expect(await matches(BUDGET)).toEqual([]);
  });

  test("a client with that much not yet billed, once a month", async () => {
    const { ws, ids, run, matches, log } = await setUp();
    const { clientId } = ws;
    const label = "Test workspace client, $200 not yet billed";
    const train = { ...ids, spentOn: "2026-12-08", description: "Train", amountCents: 10000 };
    await log(60);
    expect(await matches(UNBILLED)).toEqual([]);

    await run((tx) => tx.insert(expenses).values(train));
    expect(await matches(UNBILLED)).toEqual([
      { key: `client:${clientId}:20000:2026-12:draft_invoice`, label, clientId },
    ]);
    expect(first(await matches(UNBILLED, WEEK_LATE)).key).toBe(`client:${clientId}:20000:2027-01:draft_invoice`);
  });

  test("a timer that has run that long, but not once it is stopped", async () => {
    const { ws, run, matches, startTimer } = await setUp();
    const { id: entryId } = await startTimer("2026-12-09T07:00:00Z");
    const label = expect.stringMatching(/^Person \d+'s timer on Project, running 8:00$/);
    expect(await matches(TIMER, new Date("2026-12-09T14:59:00Z"))).toEqual([]);
    expect(await matches(TIMER)).toEqual([{ key: `timer:${entryId}:8:notify_me`, label, entryId, userId: ws.owner }]);

    const stopped = { minutes: 480, endedAt: NOW };
    await run((tx) => tx.update(timeEntries).set(stopped).where(eq(timeEntries.id, entryId)));
    expect(await matches(TIMER)).toEqual([]);
  });

  test("nothing from another workspace, even for the server, which sees them all", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    await theirs.invoice();
    await theirs.startTimer("2026-12-01T07:00:00Z");
    await theirs.changeProject({ budgetMinutes: 1 });
    await theirs.log(600);
    const found = (workspaceId: string, input: a.AutomationInput) =>
      d.asServer((tx) => a.subjectsOf(tx, workspaceId, input, WEEK_LATE));

    for (const input of [LATE, BUDGET, UNBILLED, TIMER]) {
      expect(await found(mine.ws.id, input)).toEqual([]);
      expect(await found(theirs.ws.id, input)).not.toEqual([]);
    }
  });
});

const subject = (name: string) => ({ key: `client:${name}`, label: name, clientId: name });

describe("acting on what matches", () => {
  const outcomes = (rows: (typeof automationRuns.$inferSelect)[]) =>
    rows.map(({ subjectKey, outcome }) => `${subjectKey} ${outcome}`).sort();

  async function ready(change: Partial<a.AutomationInput> = {}) {
    const set = await setUp();
    const automation = await set.added({ ...UNBILLED, ...change });
    const perform = vi.fn(async () => {});
    const act = (names: string[], now = NOW, work: (tx: Db, s: { key: string }) => Promise<void> = perform) =>
      set.run((tx) => a.fire(tx, automation, names.map(subject), work, now));
    return { ...set, automation, perform, act };
  }

  test("is done once for each, and written down", async () => {
    const { ws, automation, perform, act, runs } = await ready();
    await act(["a", "b"]);

    expect(perform.mock.calls).toEqual(["a", "b"].map((name) => [expect.anything(), subject(name)]));
    const written = { workspaceId: ws.id, automationId: automation.id, outcome: "done", ranAt: NOW, trial: false };
    expect(await runs()).toMatchObject([written, written]);
  });

  test("is never done twice for the same thing", async () => {
    const { perform, act, runs } = await ready();
    await act(["a", "a"]);
    await act(["a", "b"], WEEK_LATE);

    expect(perform).toHaveBeenCalledTimes(2);
    expect(outcomes(await runs())).toEqual(["client:a done", "client:b done"]);
  });

  test("stops at the daily limit, and carries on the next day", async () => {
    const { perform, act, runs } = await ready({ dailyLimit: 2 });
    await act(["a"]);
    await act(["a", "b", "c", "d"]);

    expect(perform).toHaveBeenCalledTimes(2);
    const held = ["client:c over_limit", "client:d over_limit"];
    expect(outcomes(await runs())).toEqual(["client:a done", "client:b done", ...held]);

    await act(["c", "d"], new Date("2026-12-10T00:00:00Z"));
    expect(perform).toHaveBeenCalledTimes(4);
  });

  test("that fails is written down, undone, and tried again, without stopping the others", async () => {
    const { ws, act, runs, run } = await ready({ dailyLimit: 2 });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const rename = (tx: Db, name: string) => tx.update(clients).set({ name }).where(eq(clients.id, ws.clientId));
    await act(["a", "b", "c"], NOW, async (tx, s) => {
      await rename(tx, s.key);
      if (s.key === "client:a") throw new Error("The mail server is down.");
      // A real database error, which would spoil the whole transaction if it weren't kept apart.
      if (s.key === "client:b") await rename(tx, "");
    });

    const row = (subjectKey: string, outcome: string, detail: string) =>
      expect.objectContaining({ subjectKey, outcome, detail });
    expect(await runs()).toHaveLength(3);
    expect(await runs()).toEqual(
      expect.arrayContaining([
        row("client:a", "failed", "The mail server is down."),
        row("client:b", "failed", "Something went wrong."),
        row("client:c", "done", ""),
      ]),
    );
    expect(logged).toHaveBeenCalledTimes(2);
    expect(await run((tx) => tx.select({ name: clients.name }).from(clients))).toEqual([{ name: "client:c" }]);

    const again = vi.fn(async () => {});
    await act(["a", "b", "c"], NOW, again);
    expect(again.mock.calls).toEqual([[expect.anything(), subject("a")]]);
  });

  test("that fails on the database is logged without what was in the query", async () => {
    const { ws, automation, act } = await ready();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const change = { name: "", email: "jane@client.example" };
    await act(["a"], NOW, async (tx) => {
      await tx.update(clients).set(change).where(eq(clients.id, ws.clientId));
    });

    expect(inspect(logged.mock.calls, { depth: null })).not.toContain(change.email);
    expect(logged.mock.calls).toEqual([["Automation failed", automation.id, "client:a", "23514", expect.any(Array)]]);
  });

  test("keeps only a short reason", async () => {
    const { act, runs } = await ready();
    vi.spyOn(console, "error").mockImplementation(() => {});
    await act(["a"], NOW, () => Promise.reject(new Error("x".repeat(1000))));
    expect(first(await runs()).detail).toHaveLength(200);
  });

  test("works for the server, which has nobody signed in", async () => {
    const { automation, perform, runs } = await ready();
    const serve = () => d.asServer((tx) => a.fire(tx, automation, [subject("a")], perform, NOW));
    await serve();
    await serve();
    expect(perform).toHaveBeenCalledTimes(1);
    expect(await runs()).toHaveLength(1);
  });
});

describe("trying a rule first", () => {
  test("shows what would happen and writes nothing down", async () => {
    const { owner, run, runs, invoice } = await setUp();
    const invoiceId = await invoice();

    const result = await run((tx) => a.tryOut(tx, owner, LATE, WEEK_LATE));

    expect(result).toMatchObject({ act: [{ invoiceId }], overLimit: [] });
    expect(await runs()).toEqual([]);
  });

  test("leaves out what was done, and marks what is past the day's limit", async () => {
    const { owner, run, added, matches, invoice } = await setUp();
    for (let i = 0; i < 3; i++) await invoice();
    const automation = await added({ ...LATE, dailyLimit: 2 });
    const found = await matches(automation, WEEK_LATE);
    await run((tx) => a.fire(tx, automation, found.slice(0, 1), async () => {}, WEEK_LATE));

    const result = await run((tx) => a.tryOut(tx, owner, automation, WEEK_LATE));

    expect(result).toEqual({ act: found.slice(1, 2), overLimit: found.slice(2) });
  });

  test("is for owners and managers", async () => {
    const { run, join } = await setUp();
    const member = await join("member");
    expect(await refused(run((tx) => a.tryOut(tx, member, LATE, NOW)))).toBe(NOT_ALLOWED);
  });
});

describe("keeping a rule", () => {
  test("starts switched off, can be changed, switched on and removed", async () => {
    const { owner, run, save, all, stored, runs } = await setUp();
    const id = await save({ ...LATE, name: "  Chase late clients  " });
    expect(await stored(id)).toMatchObject({ name: "Chase late clients", enabled: false, dailyLimit: 20 });

    await run((tx) => a.setEnabled(tx, owner, id, true));
    expect(await save({ ...BUDGET, id, dailyLimit: 3 })).toBe(id);
    const changed = await stored(id);
    const { trigger, conditions } = BUDGET;
    expect(changed).toMatchObject({ trigger, conditions, enabled: true, dailyLimit: 3 });

    await run((tx) => a.fire(tx, changed, [subject("a")], async () => {}, NOW));
    await run((tx) => a.removeAutomation(tx, owner, id));
    expect(await all()).toEqual([]);
    expect(await runs()).toEqual([]);
  });

  test.each([
    ["a trigger", { trigger: "invoice.paid" }],
    ["an action", { action: "delete_invoice" }],
    ["a number", { conditions: [{ field: "amount", is: "at_least", value: 1 }] }],
    ["a value", { conditions: [{ field: "days_late", is: "at_least", value: -1 }] }],
  ])("is refused for %s that isn't offered", async (_, change) => {
    const { owner, run, save, all } = await setUp();
    const message = "That rule isn't one of the choices. Choose again.";

    expect(await refused(save({ ...LATE, ...change }))).toBe(message);
    expect(await refused(run((tx) => a.tryOut(tx, owner, { ...LATE, ...change }, NOW)))).toBe(message);
    expect(await all()).toEqual([]);
  });

  test("is refused without a name, or with a daily limit out of range", async () => {
    const { save } = await setUp();
    for (const name of ["  ", "x".repeat(121)]) {
      expect(await refused(save({ ...LATE, name }))).toBe("Give the rule a name of 120 characters or fewer.");
    }
    for (const dailyLimit of [0, 501, 2.5]) {
      expect(await refused(save({ ...LATE, dailyLimit }))).toBe("Choose a daily limit from 1 to 500.");
    }
  });

  test("is for owners and managers, and the database holds to that", async () => {
    const { ws, save, all, join } = await setUp();
    const id = await save(LATE);
    const member = await join("member");
    const asMember = <T>(work: (tx: Db) => Promise<T>) => d.as(member.userId, work);
    const direct = { workspaceId: ws.id, name: "x", trigger: "x", action: "x" };

    expect(await refused(save(LATE, member))).toBe(NOT_ALLOWED);
    expect(await refused(asMember((tx) => a.setEnabled(tx, member, id, true)))).toBe(NOT_ALLOWED);
    expect(await refused(asMember((tx) => a.removeAutomation(tx, member, id)))).toBe(NOT_ALLOWED);
    expect(await refusal(asMember((tx) => tx.insert(automations).values(direct)))).toMatch(/row-level security/);
    expect(await all()).toHaveLength(1);

    const manager = await join("manager");
    await d.as(manager.userId, (tx) => a.setEnabled(tx, manager, id, true));
    expect(first(await all()).enabled).toBe(true);
  });

  test("in another workspace can't be touched", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    const id = await theirs.save(LATE);
    const gone = "That automation isn't there any more. Reload the page.";

    expect(await refused(mine.save({ ...LATE, id }))).toBe(gone);
    expect(await refused(mine.run((tx) => a.setEnabled(tx, mine.owner, id, true)))).toBe(gone);
    expect(await refused(mine.run((tx) => a.removeAutomation(tx, mine.owner, id)))).toBe(gone);
    expect(await theirs.stored(id)).toMatchObject({ enabled: false });
  });
});

describe("what the page shows", () => {
  type Setup = Awaited<ReturnType<typeof setUp>>;
  const listed = ({ owner, run }: Setup, now = WEEK_LATE) => run((tx) => a.listAutomations(tx, owner, now));
  const acted = (set: Setup, id: string, keys: string[], now: Date) =>
    set.run(async (tx) => {
      const automation = first(await tx.select().from(automations).where(eq(automations.id, id)));
      const subjects = keys.map((key) => ({ key, label: key, clientId: set.ws.clientId }));
      await a.fire(tx, automation, subjects, async () => {}, now);
    });

  test("each rule, with what it did in names and on the person's own day", async () => {
    const set = await setUp();
    const invoiceId = await set.invoice();
    const id = await set.save(LATE);
    await acted(set, id, [`invoice:${invoiceId}:7:email_reminder`], WEEK_LATE);

    const run = {
      id: expect.any(String),
      outcome: "done",
      reason: "",
      date: "2027-01-15",
      action: "email_reminder",
      kind: "invoice",
      named: { who: "Test workspace client", about: "INV-0001" },
    };
    const terms = { trigger: "invoice.overdue", action: "email_reminder", atLeast: 7, dailyLimit: 20 };
    expect(await listed(set)).toEqual({ doneThisMonth: 1, rules: [{ id, ...terms, enabled: false, runs: [run] }] });
  });

  test("names a project, a client and a timer, and copes with one since deleted", async () => {
    const set = await setUp();
    const { projectId, clientId } = set.ws;
    const { id: entryId } = await set.startTimer("2026-12-09T07:00:00Z");
    const id = await set.save(TIMER);
    const keys = [
      `project:${projectId}:80:notify_me`,
      `client:${clientId}:20000:2026-12:draft_invoice`,
      `timer:${entryId}:8:notify_me`,
      `timer:${crypto.randomUUID()}:8:notify_me`,
    ];
    await acted(set, id, keys, NOW);

    const { rules } = await listed(set);
    const names = first(rules).runs.map(({ kind, named }) => [kind, named]);

    expect(names).toHaveLength(4);
    expect(names).toEqual(
      expect.arrayContaining([
        ["project", { who: "Test workspace client", about: "Project" }],
        ["client", { who: "Test workspace client", about: null }],
        ["timer", { who: expect.stringMatching(/^Person/), about: "Project" }],
        ["timer", null],
      ]),
    );
  });

  test("the last 20 runs, with one for each thing held back however many nights it waited", async () => {
    const set = await setUp();
    const id = await set.save({ ...UNBILLED, dailyLimit: 1 });
    const key = (n: number) => `client:${set.ws.clientId}:${n}:2026-12:draft_invoice`;
    for (let night = 1; night <= 25; night++) {
      await acted(set, id, [key(night), key(100)], new Date(Date.UTC(2026, 10, night, 12)));
    }

    const { rules, doneThisMonth } = await listed(set, new Date("2026-11-30T12:00:00Z"));
    const { runs } = first(rules);

    expect(runs).toHaveLength(20);
    expect(runs.filter((run) => run.outcome === "over_limit")).toHaveLength(1);
    expect(runs.slice(0, 2)).toMatchObject([
      { outcome: "done", date: "2026-11-25" },
      { outcome: "over_limit", date: "2026-11-25" },
    ]);
    expect(doneThisMonth).toBe(25);
    expect((await listed(set, NOW)).doneThisMonth).toBe(0);
  });

  test("says how many chores were done, or why none were", () => {
    const on = { enabled: true };
    expect(a.choresHeadline([on], 3)).toBe("3 chores done for you this month.");
    expect(a.choresHeadline([on], 1)).toBe("1 chore done for you this month.");
    expect(a.choresHeadline([on], 0)).toBe("No chores done for you yet this month.");
    expect(a.choresHeadline([{ enabled: false }], 0)).toBe("Every automation is switched off.");
    expect(a.choresHeadline([], 0)).toBe("Nothing runs by itself yet.");
  });

  test("tries a rule in names, and counts what the daily limit would hold back", async () => {
    const set = await setUp();
    for (let i = 0; i < 2; i++) await set.invoice();

    const result = await set.run((tx) => a.preview(tx, set.owner, { ...LATE, dailyLimit: 1 }, WEEK_LATE));

    const named = { who: "Test workspace client", about: "INV-0001" };
    expect(result).toEqual({ act: [{ action: "email_reminder", kind: "invoice", named }], overLimit: 1 });
    expect(await set.runs()).toEqual([]);
  });

  test("switches every rule off at once, in this workspace only, and only for managers", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    for (const set of [mine, mine, theirs]) {
      const id = await set.save(LATE);
      await set.run((tx) => a.setEnabled(tx, set.owner, id, true));
    }
    const member = await mine.join("member");
    const asMember = <T>(work: (tx: Db) => Promise<T>) => d.as(member.userId, work);

    expect(await refused(asMember((tx) => a.switchAllOff(tx, member)))).toBe(NOT_ALLOWED);
    expect(await refused(asMember((tx) => a.listAutomations(tx, member, NOW)))).toBe(NOT_ALLOWED);
    await mine.run((tx) => a.switchAllOff(tx, mine.owner));

    expect((await mine.all()).map((row) => row.enabled)).toEqual([false, false]);
    expect((await theirs.all()).map((row) => row.enabled)).toEqual([true]);
  });
});
