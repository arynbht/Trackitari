import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { first, ownerOf, testDatabase } from "@test/database";
import { automationRuns, automations, clients, invoiceLines, invoices, profiles, timeEntries } from "@/db/schema";
import { runAutomation } from "./act";
import { sendInvoice } from "./invoices";
import { sendMail } from "./mail";
import { peopleOf } from "./people";

vi.mock("./mail", () => ({ sendMail: vi.fn(async () => {}) }));

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  vi.stubEnv("APP_URL", "https://app.example");
  d = await testDatabase();
});
afterAll(() => {
  vi.unstubAllEnvs();
  return d.close();
});
beforeEach(() => vi.mocked(sendMail).mockReset());

const NOW = new Date("2026-12-09T06:10:00Z");
const A_WEEK_LATER = new Date("2026-12-16T06:10:00Z");
const TIDE = { name: "Tide", email: "books@tide.example" };

type Rule = { trigger: string; field: string; value: number; action: string };
const LATE: Rule = { trigger: "invoice.overdue", field: "days_late", value: 5, action: "email_reminder" };

async function setUp(rule: Rule, { client = TIDE }: { client?: Partial<typeof TIDE> } = {}) {
  const ws = await d.workspace("Pike Software");
  const manager = await d.join(ws.id, "manager");
  const helper = await d.join(ws.id, "member");
  await d.as(ws.owner, (tx) => tx.update(clients).set(client).where(eq(clients.id, ws.clientId)));
  const { trigger, field, value, action } = rule;
  const conditions = [{ field, is: "at_least", value }];
  const [automation] = await d.as(ws.owner, (tx) =>
    tx
      .insert(automations)
      .values({ workspaceId: ws.id, name: "Rule", trigger, conditions, action, enabled: true })
      .returning(),
  );
  const run = (now = NOW) =>
    d.asServer(async (tx) => {
      const saved = first(await tx.select().from(automations).where(eq(automations.id, automation!.id)));
      return runAutomation(tx, saved, await peopleOf(tx, ws.id), now);
    });
  const outcomes = async () => {
    const rows = await d.as(ws.owner, (tx) => tx.select().from(automationRuns));
    return rows.map(({ outcome, detail }) => (detail ? `${outcome}: ${detail}` : outcome));
  };
  const work = (minutes: number | null, userId = ws.owner) =>
    d.as(userId, (tx) =>
      tx.insert(timeEntries).values({
        workspaceId: ws.id,
        userId,
        projectId: ws.projectId,
        workDate: "2026-12-08",
        minutes,
        startedAt: minutes === null ? new Date("2026-12-08T14:00:00Z") : null,
        source: minutes === null ? "timer" : "typed",
      }),
    );
  return { ws, manager, helper, run, outcomes, work };
}

/** A sent invoice for $100 that was due on December 1. */
async function lateInvoice({ ws }: Awaited<ReturnType<typeof setUp>>) {
  await d.as(ws.owner, async (tx) => {
    const invoice = first(
      await tx
        .insert(invoices)
        .values({
          workspaceId: ws.id,
          clientId: ws.clientId,
          currency: "USD",
          issueDate: "2026-11-01",
          dueDate: "2026-12-01",
        })
        .returning(),
    );
    await tx
      .insert(invoiceLines)
      .values({ workspaceId: ws.id, invoiceId: invoice.id, position: 1, description: "Work", amountCents: 10_000 });
    await sendInvoice(tx, ownerOf(ws), invoice.id, new Date("2026-11-01T12:00:00Z"));
  });
}

const mails = () => vi.mocked(sendMail).mock.calls.map(([mail]) => mail);

describe("a reminder", () => {
  test("goes to the client once, with what they owe and a link to pay", async () => {
    const set = await setUp(LATE);
    await lateInvoice(set);
    await set.run();
    await set.run();
    expect(mails()).toHaveLength(1);
    const [mail] = mails();
    expect(mail).toMatchObject({ to: TIDE.email, fromName: "Pike Software" });
    expect(mail?.subject).toContain("$100");
    expect(mail?.link.url).toMatch(/^https:\/\/app\.example\/c\/[\w-]{43}$/);
    expect(await set.outcomes()).toEqual(["done"]);
  });

  test("another rule already sent that day is left alone, that night and the next", async () => {
    const set = await setUp(LATE);
    await lateInvoice(set);
    const second = {
      workspaceId: set.ws.id,
      name: "Second",
      trigger: LATE.trigger,
      action: LATE.action,
      enabled: true,
    };
    const conditions = [{ field: LATE.field, is: "at_least", value: 7 }];
    const [rule] = await d.as(set.ws.owner, (tx) =>
      tx
        .insert(automations)
        .values({ ...second, conditions })
        .returning(),
    );
    const runSecond = (now: Date) =>
      d.asServer(async (tx) => runAutomation(tx, rule!, await peopleOf(tx, set.ws.id), now));
    await set.run();
    await runSecond(NOW);
    await runSecond(A_WEEK_LATER);
    expect(mails()).toHaveLength(1);
    expect((await set.outcomes()).sort()).toEqual(["done", "nothing_to_do"]);
  });

  test("that isn't accepted is tried again the next night", async () => {
    const set = await setUp(LATE);
    await lateInvoice(set);
    vi.mocked(sendMail).mockRejectedValueOnce(new Error("Email was not accepted: down"));
    await set.run();
    expect(await set.outcomes()).toEqual(["failed: Email was not accepted: down"]);
    await set.run();
    expect(mails()).toHaveLength(2);
    expect((await set.outcomes()).sort()).toEqual(["done", "failed: Email was not accepted: down"]);
  });

  test("to a client with no email address says so, and sends nothing", async () => {
    const set = await setUp(LATE, { client: { ...TIDE, email: "" } });
    await lateInvoice(set);
    await set.run();
    expect(mails()).toEqual([]);
    expect(await set.outcomes()).toEqual(["failed: Tide has no email address. Add one on their page."]);
  });
});

test("a rule changed from telling you to emailing the client emails those it told you about", async () => {
  const set = await setUp({ ...LATE, action: "notify_me" });
  await lateInvoice(set);
  await set.run();
  expect(mails().map((mail) => mail.to)).not.toContain(TIDE.email);
  const told = mails().length;
  await d.as(set.ws.owner, (tx) => tx.update(automations).set({ action: "email_reminder" }));
  await set.run();
  await set.run();
  expect(
    mails()
      .slice(told)
      .map((mail) => mail.to),
  ).toEqual([TIDE.email]);
});

describe("telling the team", () => {
  test("goes to owners and managers, and says which rule it was", async () => {
    const set = await setUp({ trigger: "client.unbilled", field: "cents", value: 10_000, action: "notify_me" });
    await set.work(90);
    await set.run();
    const wanted = [set.ws.owner, set.manager].map((id) => `${id}@example.com`).sort();
    expect(
      mails()
        .map((mail) => mail.to)
        .sort(),
    ).toEqual(wanted);
    expect(mails()[0]?.subject).toBe("Tide, $150 not yet billed");
    expect(mails()[0]?.paragraphs[1]).toContain("When a client has $100 or more not yet billed, tell me.");
  });

  test("a forgotten timer goes to the person who forgot it", async () => {
    const set = await setUp({ trigger: "timer.running", field: "hours", value: 8, action: "notify_me" });
    await d.as(set.helper, (tx) => tx.update(profiles).set({ name: "Sam" }).where(eq(profiles.id, set.helper)));
    await set.work(null, set.helper);
    await set.run();
    expect(mails()).toMatchObject([{ to: `${set.helper}@example.com`, link: { url: "https://app.example/today" } }]);
  });
});

test("a draft is made for the client, once a month", async () => {
  const set = await setUp({ trigger: "client.unbilled", field: "cents", value: 10_000, action: "draft_invoice" });
  await set.work(90);
  await set.run();
  await set.work(120);
  await set.run(A_WEEK_LATER);
  const drafts = await d.as(set.ws.owner, (tx) => tx.select().from(invoices));
  expect(drafts).toMatchObject([{ clientId: set.ws.clientId, sentAt: null, createdBy: set.ws.owner }]);
  expect(await set.outcomes()).toEqual(["done"]);
});
