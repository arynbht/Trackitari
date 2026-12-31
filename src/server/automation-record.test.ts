import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { first, ownerOf, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { automations, automationRuns, timeEntries } from "@/db/schema";
import { messageFrom } from "./action";
import * as record from "./automation-record";
import * as a from "./automations";
import { draftInvoice, sendInvoice } from "./invoices";
import type { Member } from "./member";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

/** Invoices sent now are due on 2027-01-08. */
const NOW = new Date("2026-12-09T15:00:00Z");
const WEEK_LATE = new Date("2027-01-15T12:00:00Z");
const NOT_ALLOWED = "Only an owner or a manager can change automations.";

const rule = (trigger: string, field: string, value: number, action = "notify_me"): a.AutomationInput => {
  const conditions = [{ field, is: "at_least", value }];
  return { id: null, name: "A rule", trigger, conditions, action, dailyLimit: 20 };
};
const LATE = rule("invoice.overdue", "days_late", 7, "email_reminder");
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

  const save = (input: a.AutomationInput) => run((tx) => a.saveAutomation(tx, owner, input));
  const all = () => run((tx) => tx.select().from(automations));
  const runs = () => run((tx) => tx.select().from(automationRuns));
  const entry = (values: Partial<typeof timeEntries.$inferInsert>) =>
    run(async (tx) => {
      const row = { ...ids, workDate: "2026-12-08", ...values };
      return first(await tx.insert(timeEntries).values(row).returning());
    });
  const startTimer = (startedAt: string) => entry({ startedAt: new Date(startedAt) });
  /** One hour, $100, sent. */
  const invoice = async () => {
    await entry({ minutes: 60 });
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

  return { ws, owner, run, save, all, runs, startTimer, invoice, join };
}

type Setup = Awaited<ReturnType<typeof setUp>>;

describe("what the page shows", () => {
  const listed = ({ owner, run }: Setup, now = WEEK_LATE) => run((tx) => record.listAutomations(tx, owner, now));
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
    expect(await listed(set)).toEqual({
      doneThisMonth: 1,
      rules: [{ id, ...terms, enabled: false, removed: false, runs: [run] }],
    });
  });

  test("a deleted one that did something, with what it did, and it still counts", async () => {
    const set = await setUp();
    const invoiceId = await set.invoice();
    const id = await set.save(LATE);
    await acted(set, id, [`invoice:${invoiceId}:7:email_reminder`], WEEK_LATE);
    const unused = await set.save(TIMER);
    for (const one of [id, unused]) await set.run((tx) => a.removeAutomation(tx, set.owner, one, WEEK_LATE));

    const { doneThisMonth, rules } = await listed(set);
    expect(doneThisMonth).toBe(1);
    expect(rules).toMatchObject([{ id, removed: true, enabled: false, runs: [{ named: { about: "INV-0001" } }] }]);
    // One that never did anything leaves nothing behind.
    expect(await set.all()).toHaveLength(1);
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
    expect(record.choresHeadline([on], 3)).toBe("3 chores done for you this month.");
    expect(record.choresHeadline([on], 1)).toBe("1 chore done for you this month.");
    expect(record.choresHeadline([on], 0)).toBe("No chores done for you yet this month.");
    expect(record.choresHeadline([{ enabled: false }], 0)).toBe("Every automation is switched off.");
    expect(record.choresHeadline([], 0)).toBe("Nothing runs by itself yet.");
  });

  test("tries a rule in names, and counts what the daily limit would hold back", async () => {
    const set = await setUp();
    for (let i = 0; i < 2; i++) await set.invoice();

    const result = await set.run((tx) => record.preview(tx, set.owner, { ...LATE, dailyLimit: 1 }, WEEK_LATE));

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
    expect(await refused(asMember((tx) => record.listAutomations(tx, member, NOW)))).toBe(NOT_ALLOWED);
    await mine.run((tx) => a.switchAllOff(tx, mine.owner));

    expect((await mine.all()).map((row) => row.enabled)).toEqual([false, false]);
    expect((await theirs.all()).map((row) => row.enabled)).toEqual([true]);
  });
});
