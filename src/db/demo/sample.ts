import { eq, sql } from "drizzle-orm";
import { hourlyAmount } from "@/domain/money";
import { addDays, instantAt } from "@/domain/time";
import type { Db } from "../client";
import * as t from "../schema";
import { DEMO_NOW, DEMO_TODAY, DEMO_USER_ID, DEMO_WORKSPACE_ID, TEAMMATE_ID, TZ } from "./cast";
import { fillDesk, fillTasks } from "./desk";
import { fillYear } from "./year";

type Source = (typeof t.entrySource.enumValues)[number];
/** Day, start and end in minutes after midnight, project, note, where the note came from. */
type Row = [string, number, number, keyof typeof PROJECTS, string, Source, string];

const CLIENTS = {
  harbor: {
    name: "Harbor Dental",
    color: "sun",
    rateCents: 12000,
    email: "accounts@harbordental.example",
    roundMinutes: 15,
    noteRequired: true,
  },
  northline: { name: "Northline Freight", color: "coral", rateCents: 9500, email: "billing@northline.example" },
  calloway: { name: "Calloway Architects", color: "sky", rateCents: 11000, email: "studio@calloway.example" },
  marsh: { name: "Marsh Bakery", color: "mint", rateCents: 9400, email: "hello@marshbakery.example" },
  fernwood: { name: "Fernwood School", color: "lilac", rateCents: 10500, email: "office@fernwood.example" },
  office: { name: "Our own work", color: "sand", rateCents: null, email: "" },
} as const;

const PROJECTS = {
  booking: {
    client: "harbor",
    code: "HAR-2",
    name: "Online booking",
    budgetMinutes: 40 * 60,
    startsOn: "2026-11-09",
  },
  dispatch: { client: "northline", code: "NOR-2", name: "Dispatch board", budgetMinutes: 60 * 60 },
  brand: { client: "calloway", code: "CAL-2", name: "New website", budgetMinutes: 25 * 60 },
  orders: { client: "marsh", code: "MAR-2", name: "Order form", budgetMinutes: 10 * 60 },
  admin: { client: "office", name: "Admin", budgetMinutes: null },
} as const;

const MON = "2026-12-07";
const TUE = "2026-12-08";

const NOT_BILLED: Row[] = [
  ["2026-12-01", 540, 735, "booking", "Built the list of open times", "github", "From 6 commits"],
  ["2026-12-02", 525, 705, "booking", "Patients can move a visit themselves", "github", "From 8 commits"],
  ["2026-12-02", 780, 960, "dispatch", "Drivers see their next three stops", "github", "From 5 commits"],
  ["2026-12-03", 540, 720, "booking", "Sends a confirmation by email", "github", "From 1 merged pull request"],
  ["2026-12-03", 780, 960, "dispatch", "Late loads turn red on the board", "github", "From 4 commits"],
  ["2026-12-04", 540, 690, "booking", "Tested booking with the front desk", "calendar", "From your calendar"],
  ["2026-12-04", 720, 885, "dispatch", "Fixed loads showing on the wrong day", "github", "From 3 commits"],
  [MON, 510, 690, "booking", "Set up the booking calendar", "github", "From 9 commits"],
  [MON, 700, 835, "dispatch", "Reviewed the dispatch board with their team", "calendar", "From your calendar"],
  [MON, 870, 960, "brand", "New project pages", "github", "From 5 commits"],
  [TUE, 500, 695, "booking", "Reminder texts before each visit", "github", "From 11 commits"],
  [TUE, 710, 900, "dispatch", "Driver app keeps working with no signal", "github", "From 2 merged pull requests"],
  [TUE, 915, 1005, "dispatch", "Call log on the dispatch board", "github", "From 4 commits"],
  [DEMO_TODAY, 510, 600, "booking", "Booking page shows open times only", "github", "From 4 commits"],
  [DEMO_TODAY, 615, 705, "dispatch", "Planned the driver calls feature", "calendar", "From your calendar"],
];

/** Sam's time on Harbor. Nobody has approved it, so none of it can be billed yet. */
const SAMS: Row[] = [
  ["2026-12-02", 780, 870, "booking", "Logins for three people at the front desk", "github", "From 4 commits"],
  ["2026-12-03", 795, 870, "booking", "The front desk can move a visit", "github", "From 3 commits"],
  ["2026-12-04", 600, 690, "booking", "Tried every login on the office computers", "typed", "Typed by Sam"],
  [MON, 780, 855, "booking", "Wrote the confirmation email", "github", "From 2 commits"],
  [TUE, 675, 750, "booking", "The email says where to park", "github", "From 2 commits"],
];

const NOVEMBER: Row[] = [
  ["2026-10-27", 540, 840, "orders", "Order form with pickup times", "github", "From 12 commits"],
  ["2026-10-28", 540, 840, "orders", "Emails the kitchen every new order", "github", "From 7 commits"],
  ["2026-11-10", 540, 900, "booking", "First version of the booking page", "github", "From 14 commits"],
  ["2026-11-12", 540, 840, "booking", "Accounts for the front desk", "github", "From 9 commits"],
  ["2026-11-17", 540, 900, "dispatch", "Loads and drivers on one board", "github", "From 16 commits"],
  ["2026-11-19", 540, 780, "dispatch", "Search by load number", "github", "From 6 commits"],
];

/** Commits by minute of the day, for the dots under each block. */
const COMMITS: [string, number, keyof typeof PROJECTS, string][] = [
  [DEMO_TODAY, 545, "booking", "Hide times that are already taken"],
  [DEMO_TODAY, 572, "booking", "Show times in the patient's own time zone"],
  [DEMO_TODAY, 581, "booking", "Test the last slot of the day"],
  [DEMO_TODAY, 594, "booking", "Gray out days with nothing open"],
  [DEMO_TODAY, 714, "booking", "Hold a slot while someone is booking it"],
  [DEMO_TODAY, 729, "booking", "Release held slots after five minutes"],
  [DEMO_TODAY, 741, "booking", "Test two people booking the same slot"],
  [DEMO_TODAY, 772, "brand", "Large photo on the home page"],
  [DEMO_TODAY, 810, "brand", "Load the photo faster on phones"],
  [TUE, 530, "booking", "Queue a text the day before a visit"],
  [TUE, 570, "booking", "Let patients turn texts off"],
  [TUE, 655, "booking", "Retry a text that fails"],
  [TUE, 760, "dispatch", "Save changes on the phone first"],
  [TUE, 850, "dispatch", "Send saved changes when signal returns"],
  [TUE, 940, "dispatch", "Log each call with the driver"],
  [MON, 540, "booking", "Opening hours by day"],
  [MON, 640, "booking", "Block out holidays"],
  [MON, 890, "brand", "Project page layout"],
  [MON, 931, "brand", "Photo gallery"],
];

const one = <T>(rows: T[]): T => {
  const row = rows[0];
  if (!row) throw new Error("The sample data did not save.");
  return row;
};

export async function fillSample(db: Db): Promise<void> {
  const ws = DEMO_WORKSPACE_ID;
  for (const [id, email, name] of [
    [DEMO_USER_ID, "jordan@example.com", "Jordan Pike"],
    [TEAMMATE_ID, "sam@example.com", "Sam Whitlow"],
  ]) {
    await db.execute(sql`insert into auth.users (id, email, raw_user_meta_data)
      values (${id}, ${email}, ${JSON.stringify({ name })}::jsonb)`);
  }
  await db.update(t.profiles).set({ timezone: TZ });
  await db.update(t.profiles).set({ githubLogin: "jordan-pike" }).where(eq(t.profiles.id, DEMO_USER_ID));
  await db.insert(t.workspaces).values({
    id: ws,
    name: "Pike Software",
    timezone: TZ,
    defaultRateCents: 10000,
    nextInvoiceNumber: 41,
    address: "118 Wharf Street\nPortland, ME 04101",
    invoiceFooter: "Thank you. Pay by card from your page, or by bank transfer.",
  });
  await db.insert(t.memberships).values([
    { workspaceId: ws, userId: DEMO_USER_ID, role: "owner" },
    { workspaceId: ws, userId: TEAMMATE_ID, role: "member" },
  ]);

  const clientIds = new Map<string, string>();
  for (const [key, client] of Object.entries(CLIENTS)) {
    const row = one(
      await db
        .insert(t.clients)
        .values({ workspaceId: ws, ...client })
        .returning(),
    );
    clientIds.set(key, row.id);
  }
  const projectIds = new Map<string, string>();
  for (const [key, { client, ...project }] of Object.entries(PROJECTS)) {
    const clientId = clientIds.get(client) ?? "";
    const billable = client !== "office";
    const row = one(
      await db
        .insert(t.projects)
        .values({ workspaceId: ws, clientId, billable, ...project })
        .returning(),
    );
    projectIds.set(key, row.id);
  }
  const project = (key: string) => projectIds.get(key) ?? "";
  const projectNames = new Map(Object.entries(PROJECTS).map(([key, { name }]) => [project(key), name]));

  // Set before any time is logged, because time keeps the rate it was logged at.
  await db.insert(t.projectRates).values({
    workspaceId: ws,
    projectId: project("booking"),
    userId: TEAMMATE_ID,
    rateCents: 9500,
  });

  const entry = ([day, from, to, key, note, source, sourceLabel]: Row, userId = DEMO_USER_ID) => ({
    workspaceId: ws,
    userId,
    projectId: project(key),
    workDate: day,
    startedAt: instantAt(day, from, TZ),
    endedAt: instantAt(day, to, TZ),
    minutes: to - from,
    billable: key !== "admin",
    note,
    source,
    sourceLabel,
  });
  await db.insert(t.timeEntries).values(NOT_BILLED.map((row) => entry(row)));
  await db
    .insert(t.timeEntries)
    .values([
      ...SAMS.map((row) => entry(row, TEAMMATE_ID)),
      entry([MON, 540, 720, "admin", "Set up the new laptop", "typed", "Typed by Sam"], TEAMMATE_ID),
      entry([TUE, 540, 660, "admin", "Read the dispatch board code", "typed", "Typed by Sam"], TEAMMATE_ID),
    ]);
  await db.insert(t.timeEntries).values({
    workspaceId: ws,
    userId: DEMO_USER_ID,
    projectId: project("brand"),
    workDate: DEMO_TODAY,
    startedAt: instantAt(DEMO_TODAY, 746, TZ),
    note: "Home page",
    source: "timer",
    sourceLabel: "Your timer",
  });

  const old = await db
    .insert(t.timeEntries)
    .values(NOVEMBER.map((row) => entry(row)))
    .returning();
  await fillTasks(db, project);
  /** From here on, Jordan does things at this moment, so each invoice has a history that makes sense. */
  const on = (moment: Date) =>
    db.execute(sql`select set_config('app.now', ${moment.toISOString()}, false),
      set_config('request.jwt.claims', ${JSON.stringify({ sub: DEMO_USER_ID })}, false)`);
  const bill = async (key: "marsh" | "harbor" | "northline", number: string, issued: string, due: string) => {
    const mine = old.filter((e) =>
      Object.entries(PROJECTS).some(([p, v]) => v.client === key && project(p) === e.projectId),
    );
    await on(instantAt(issued, 990, TZ));
    const invoice = one(
      await db
        .insert(t.invoices)
        .values({
          workspaceId: ws,
          clientId: clientIds.get(key) ?? "",
          number,
          issueDate: issued,
          dueDate: due,
          periodStart: `${issued.slice(0, 8)}01`,
          periodEnd: issued,
          createdBy: DEMO_USER_ID,
        })
        .returning(),
    );
    await db.insert(t.invoiceLines).values(
      mine.map((e, i) => ({
        workspaceId: ws,
        invoiceId: invoice.id,
        position: i + 1,
        heading: projectNames.get(e.projectId) ?? "",
        workDate: e.workDate,
        description: e.note,
        minutes: e.minutes,
        rateCents: e.rateCents,
        amountCents: hourlyAmount(e.minutes ?? 0, e.rateCents),
      })),
    );
    await db
      .insert(t.billedTime)
      .values(mine.map((e) => ({ workspaceId: ws, invoiceId: invoice.id, timeEntryId: e.id })));
    await on(instantAt(issued, 1020, TZ));
    await db
      .update(t.invoices)
      .set({ sentAt: instantAt(issued, 1020, TZ) })
      .where(eq(t.invoices.id, invoice.id));
    return invoice.id;
  };
  await fillYear(db, { clientId: (key) => clientIds.get(key) ?? "", as: on });
  const late = await bill("marsh", "INV-0038", "2026-10-31", "2026-11-30");
  const paid = await bill("harbor", "INV-0039", "2026-11-30", "2026-12-30");
  await bill("northline", "INV-0040", "2026-11-30", "2026-12-30");
  await on(instantAt(addDays(DEMO_TODAY, -2), 610, TZ));
  await db.insert(t.payments).values({
    workspaceId: ws,
    invoiceId: paid,
    amountCents: 132000,
    method: "bank",
    receivedOn: addDays(DEMO_TODAY, -2),
    recordedBy: DEMO_USER_ID,
  });
  await on(DEMO_NOW);
  await db.execute(sql`select set_config('request.jwt.claims', '', false)`);

  await db.insert(t.repos).values([
    { workspaceId: ws, projectId: project("booking"), fullName: "pike-software/harbor-booking" },
    { workspaceId: ws, projectId: project("dispatch"), fullName: "pike-software/northline-dispatch" },
    { workspaceId: ws, projectId: project("brand"), fullName: "pike-software/calloway-site" },
  ]);
  await db.insert(t.activityEvents).values(
    COMMITS.map(([day, minute, key, title], i) => ({
      workspaceId: ws,
      userId: DEMO_USER_ID,
      projectId: project(key),
      source: "github" as const,
      externalId: `sample-${i}`,
      happenedAt: instantAt(day, minute, TZ),
      title,
    })),
  );
  await db.insert(t.activityEvents).values({
    workspaceId: ws,
    userId: DEMO_USER_ID,
    projectId: project("booking"),
    source: "calendar",
    externalId: "sample-call",
    happenedAt: instantAt(DEMO_TODAY, 900, TZ),
    endedAt: instantAt(DEMO_TODAY, 945, TZ),
    title: "Call with Harbor",
  });
  await db.insert(t.suggestions).values({
    workspaceId: ws,
    userId: DEMO_USER_ID,
    projectId: project("booking"),
    workDate: DEMO_TODAY,
    startedAt: instantAt(DEMO_TODAY, 705, TZ),
    endedAt: instantAt(DEMO_TODAY, 746, TZ),
    note: "Stopped two people booking the same slot",
    source: "github",
    sourceLabel: "3 commits to harbor-booking",
  });
  await db.insert(t.expenses).values({
    workspaceId: ws,
    userId: DEMO_USER_ID,
    projectId: project("booking"),
    spentOn: "2026-12-03",
    description: "Text message credits",
    amountCents: 4500,
  });

  const estimate = one(
    await db
      .insert(t.estimates)
      .values({
        workspaceId: ws,
        clientId: clientIds.get("calloway") ?? "",
        title: "Client login for drawings",
        validUntil: "2027-01-08",
      })
      .returning(),
  );
  await db.insert(t.estimateLines).values([
    {
      workspaceId: ws,
      estimateId: estimate.id,
      position: 1,
      description: "Sign-in for each client",
      minutes: 480,
      rateCents: 11000,
      amountCents: 88000,
    },
    {
      workspaceId: ws,
      estimateId: estimate.id,
      position: 2,
      description: "Upload and view drawings",
      minutes: 720,
      rateCents: 11000,
      amountCents: 132000,
    },
  ]);
  await db
    .update(t.estimates)
    .set({ sentAt: instantAt("2026-12-08", 960, TZ) })
    .where(eq(t.estimates.id, estimate.id));
  await db.insert(t.recurringInvoices).values([
    {
      workspaceId: ws,
      clientId: clientIds.get("harbor") ?? "",
      description: "Hosting and backups",
      amountCents: 12000,
      dayOfMonth: 1,
      nextOn: "2027-01-01",
    },
    {
      workspaceId: ws,
      clientId: clientIds.get("northline") ?? "",
      description: "Support, up to 3 hours",
      amountCents: 28500,
      dayOfMonth: 15,
      nextOn: "2026-12-15",
    },
  ]);
  const remindedAt = instantAt("2026-12-07", 70, TZ);
  const reminder = one(
    await db
      .insert(t.automations)
      .values({
        workspaceId: ws,
        name: "Remind clients who are late",
        trigger: "invoice.overdue",
        conditions: [{ field: "days_late", is: "at_least", value: 7 }],
        action: "email_reminder",
        enabled: true,
      })
      .returning(),
  );
  await db.insert(t.reminders).values({
    workspaceId: ws,
    invoiceId: late,
    daysLate: 7,
    sentTo: CLIENTS.marsh.email,
    sentAt: remindedAt,
  });
  await db.insert(t.automationRuns).values({
    workspaceId: ws,
    automationId: reminder.id,
    subjectKey: `invoice:${late}:7:email_reminder`,
    outcome: "done",
    ranAt: remindedAt,
  });
  await db.insert(t.automations).values([
    {
      workspaceId: ws,
      name: "Warn me at 80% of a budget",
      trigger: "project.budget",
      conditions: [{ field: "percent_used", is: "at_least", value: 80 }],
      action: "notify_me",
      enabled: true,
    },
  ]);
  await fillDesk(db, { clientId: (key) => clientIds.get(key) ?? "", projectId: project });
}
