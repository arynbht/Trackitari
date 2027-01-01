import { and, eq, like } from "drizzle-orm";
import type { Tx } from "@/data/db";
import * as t from "@/data/schema";
import { instantAt } from "@/domain/time";
import { fillExpenses } from "./expenses";
import { fillEstimates } from "./estimates";
import { fillMoney } from "./money";
import { fillTools } from "./tools";

/** The sample: made-up people, clients and amounts, frozen on one Wednesday afternoon. */
export const SAMPLE_TODAY = "2026-12-09";
export const SAMPLE_ZONE = "America/New_York";
const TODAY = SAMPLE_TODAY;
const TZ = SAMPLE_ZONE;
export const SAMPLE_NOW = instantAt(TODAY, 13 * 60 + 47, TZ);

type Source = (typeof t.timeEntries.source.enumValues)[number];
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

const LOGGED: Row[] = [
  ["2026-12-01", 540, 735, "booking", "Built the list of open times", "commits", "From 6 commits"],
  ["2026-12-02", 525, 705, "booking", "Patients can move a visit themselves", "commits", "From 8 commits"],
  ["2026-12-02", 780, 960, "dispatch", "Drivers see their next three stops", "commits", "From 5 commits"],
  ["2026-12-03", 540, 720, "booking", "Sends a confirmation by email", "commits", "From 5 commits"],
  ["2026-12-03", 780, 960, "dispatch", "Late loads turn red on the board", "commits", "From 4 commits"],
  ["2026-12-04", 540, 690, "booking", "Tested booking with the front desk", "calendar", "From your calendar"],
  ["2026-12-04", 720, 885, "dispatch", "Fixed loads showing on the wrong day", "commits", "From 3 commits"],
  [MON, 510, 690, "booking", "Set up the booking calendar", "commits", "From 9 commits"],
  [MON, 700, 835, "dispatch", "Reviewed the dispatch board with their team", "calendar", "From your calendar"],
  [MON, 870, 960, "brand", "New project pages", "commits", "From 5 commits"],
  [TUE, 500, 695, "booking", "Reminder texts before each visit", "commits", "From 11 commits"],
  [TUE, 710, 900, "dispatch", "Driver app keeps working with no signal", "commits", "From 6 commits"],
  [TUE, 915, 1005, "dispatch", "Call log on the dispatch board", "commits", "From 4 commits"],
  [TODAY, 510, 600, "booking", "Booking page shows open times only", "commits", "From 4 commits"],
  [TODAY, 615, 705, "dispatch", "Planned the driver calls feature", "calendar", "From your calendar"],
];

/** Commits by minute of the day, for the dots under each block. */
const COMMITS: [string, number, keyof typeof PROJECTS, string][] = [
  [TODAY, 545, "booking", "Hide times that are already taken"],
  [TODAY, 572, "booking", "Show times in the patient's own time zone"],
  [TODAY, 581, "booking", "Test the last slot of the day"],
  [TODAY, 594, "booking", "Gray out days with nothing open"],
  [TODAY, 714, "booking", "Hold a slot while someone is booking it"],
  [TODAY, 729, "booking", "Release held slots after five minutes"],
  [TODAY, 741, "booking", "Test two people booking the same slot"],
  [TODAY, 772, "brand", "Large photo on the home page"],
  [TODAY, 810, "brand", "Load the photo faster on phones"],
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

/** Name, hours guessed, and words that say which logged time belongs to it. */
const BOOKING_TASKS: [string, number, string[]][] = [
  ["Calendar that shows open times", 15.75, ["%open times%", "%booking page%", "%booking calendar%"]],
  ["Patients can move a visit", 4, ["Patients can move%"]],
  ["Confirmations and reminders", 9, ["%confirmation%", "Reminder texts%"]],
  ["Accounts for the front desk", 11, ["%front desk%"]],
  ["Check it on old phones", 2, []],
];

type Keys<K> = (key: K) => string;

export async function fillSample(tx: Tx): Promise<void> {
  await tx.update(t.business).set({
    name: "Pike Software",
    person: "Jordan Pike",
    email: "jordan@example.com",
    address: "118 Wharf Street\nPortland, ME 04101",
    timezone: TZ,
    rateCents: 10000,
    nextInvoice: 1042,
    targetMinutes: 30 * 60,
    started: true,
    claudeCode: true,
  });
  const clientIds = new Map<string, string>();
  for (const [key, client] of Object.entries(CLIENTS)) {
    const [row] = await tx.insert(t.clients).values(client).returning({ id: t.clients.id });
    clientIds.set(key, row?.id ?? "");
  }
  const client: Keys<keyof typeof CLIENTS> = (key) => clientIds.get(key) ?? "";
  const projectIds = new Map<string, string>();
  for (const [key, { client: owner, ...project }] of Object.entries(PROJECTS)) {
    const values = { clientId: client(owner), billable: owner !== "office", ...project };
    const [row] = await tx.insert(t.projects).values(values).returning({ id: t.projects.id });
    projectIds.set(key, row?.id ?? "");
  }
  const project: Keys<keyof typeof PROJECTS> = (key) => projectIds.get(key) ?? "";
  await fillTime(tx, project);
  await fillTasks(tx, project);
  await fillPeople(tx, client, project);
  await fillMoney(tx, client);
  await fillExpenses(tx, client, project);
  await fillEstimates(tx, client);
  await fillTools(tx, project);
}

async function fillTime(tx: Tx, project: Keys<keyof typeof PROJECTS>) {
  await tx.insert(t.timeEntries).values(
    LOGGED.map(([day, from, to, key, note, source, sourceLabel]) => ({
      projectId: project(key),
      workDate: day,
      startedAt: instantAt(day, from, TZ),
      endedAt: instantAt(day, to, TZ),
      minutes: to - from,
      billable: key !== "admin",
      note,
      source,
      sourceLabel,
    })),
  );
  await tx.insert(t.timeEntries).values({
    projectId: project("brand"),
    workDate: TODAY,
    startedAt: instantAt(TODAY, 746, TZ),
    note: "Home page",
    source: "timer",
    sourceLabel: "Your timer",
  });
  await tx.insert(t.suggestions).values({
    projectId: project("booking"),
    workDate: TODAY,
    startedAt: instantAt(TODAY, 705, TZ),
    endedAt: instantAt(TODAY, 746, TZ),
    note: "Stopped two people booking the same slot",
    source: "commits",
    sourceLabel: "3 commits to harbor-booking",
  });
  await tx.insert(t.activity).values({
    projectId: project("booking"),
    source: "calendar",
    externalId: "sample-call",
    happenedAt: instantAt(TODAY, 900, TZ),
    endedAt: instantAt(TODAY, 945, TZ),
    title: "Call with Harbor",
  });
  await tx.insert(t.activity).values(
    COMMITS.map(([day, minute, key, title], i) => ({
      projectId: project(key),
      source: "commits" as const,
      externalId: `sample-${i}`,
      happenedAt: instantAt(day, minute, TZ),
      title,
    })),
  );
}

async function fillTasks(tx: Tx, project: Keys<keyof typeof PROJECTS>) {
  await tx.insert(t.tasks).values([
    ...BOOKING_TASKS.map(([name, hours], position) => ({
      projectId: project("booking"),
      name,
      estimateMinutes: hours * 60,
      position,
      doneAt: position === 1 ? instantAt("2026-12-02", 720, TZ) : null,
    })),
    { projectId: project("dispatch"), name: "Driver calls", estimateMinutes: 600 },
    { projectId: project("brand"), name: "Home page", estimateMinutes: 480 },
  ]);
  for (const [name, , words] of BOOKING_TASKS) {
    const [task] = await tx.select({ id: t.tasks.id }).from(t.tasks).where(eq(t.tasks.name, name));
    for (const said of words) {
      await tx
        .update(t.timeEntries)
        .set({ taskId: task?.id })
        .where(and(eq(t.timeEntries.projectId, project("booking")), like(t.timeEntries.note, said)));
    }
  }
}

async function fillPeople(tx: Tx, client: Keys<keyof typeof CLIENTS>, project: Keys<keyof typeof PROJECTS>) {
  await tx.insert(t.contacts).values([
    {
      clientId: client("harbor"),
      name: "Priya Nair",
      role: "Office manager, gets the invoices",
      email: "priya@harbordental.example",
    },
    { clientId: client("harbor"), name: "Dr. Owen Hale", role: "Owner, approves estimates", phone: "(207) 555-0142" },
    {
      clientId: client("northline"),
      name: "Marta Lindqvist",
      role: "Runs dispatch",
      email: "marta@northline.example",
      phone: "(207) 555-0177",
    },
    { clientId: client("calloway"), name: "Theo Calloway", role: "Partner", email: "theo@calloway.example" },
  ]);
  await tx.insert(t.notes).values([
    {
      clientId: client("harbor"),
      body: "Call after 4, the front desk is busy before that. They close the last week of December.",
      createdAt: instantAt("2026-11-12", 990, TZ),
    },
    {
      clientId: client("harbor"),
      projectId: project("booking"),
      body: "Owen wants cleanings and new patients booked separately. New patients get 60 minutes.",
      createdAt: instantAt("2026-11-16", 660, TZ),
    },
  ]);
}
