import { and, eq, like } from "drizzle-orm";
import { instantAt } from "@/domain/time";
import type { Db } from "../client";
import * as t from "../schema";
import { DEMO_USER_ID, DEMO_WORKSPACE_ID, TEAMMATE_ID, TZ } from "./cast";

/** Everything around the hours: tasks, people, notes, files, reports and what each person is paid. */

type Context = { clientId: (key: string) => string; projectId: (key: string) => string };

const ws = { workspaceId: DEMO_WORKSPACE_ID };

/** Name, hours guessed, who is on it, and words that say which logged time belongs to it. */
const BOOKING_TASKS: [string, number, string, string[]][] = [
  ["Calendar that shows open times", 15.75, DEMO_USER_ID, ["%open times%", "%booking page%", "%booking calendar%"]],
  ["Patients can move a visit", 4, DEMO_USER_ID, ["Patients can move%"]],
  ["Confirmations and reminders", 9, DEMO_USER_ID, ["%confirmation%", "Reminder texts%", "%where to park%"]],
  ["Accounts for the front desk", 11, TEAMMATE_ID, ["%front desk%", "%login%"]],
  ["Check it on old phones", 2, DEMO_USER_ID, []],
];

export async function fillDesk(db: Db, { clientId, projectId }: Context): Promise<void> {
  await db.insert(t.contacts).values([
    {
      ...ws,
      clientId: clientId("harbor"),
      name: "Priya Nair",
      role: "Office manager, gets the invoices",
      email: "priya@harbordental.example",
    },
    {
      ...ws,
      clientId: clientId("harbor"),
      name: "Dr. Owen Hale",
      role: "Owner, approves estimates",
      phone: "(207) 555-0142",
    },
    {
      ...ws,
      clientId: clientId("northline"),
      name: "Marta Lindqvist",
      role: "Runs dispatch",
      email: "marta@northline.example",
      phone: "(207) 555-0177",
    },
    { ...ws, clientId: clientId("calloway"), name: "Theo Calloway", role: "Partner", email: "theo@calloway.example" },
  ]);
  await db.insert(t.notes).values([
    {
      ...ws,
      clientId: clientId("harbor"),
      writtenBy: DEMO_USER_ID,
      body: "Call after 4, the front desk is busy before that. They close the last week of December.",
      createdAt: instantAt("2026-11-12", 990, TZ),
    },
    {
      ...ws,
      clientId: clientId("harbor"),
      projectId: projectId("booking"),
      writtenBy: DEMO_USER_ID,
      body: "Owen wants cleanings and new patients booked separately. New patients get 60 minutes.",
      createdAt: instantAt("2026-11-16", 660, TZ),
    },
  ]);
  await fillFiles(db, { clientId, projectId });
  await db.insert(t.personTerms).values([
    { ...ws, userId: DEMO_USER_ID, weekMinutes: 30 * 60 },
    { ...ws, userId: TEAMMATE_ID, contractor: true, payCents: 5500, weekMinutes: 20 * 60 },
  ]);
  await db.insert(t.dailyReports).values([
    {
      ...ws,
      userId: TEAMMATE_ID,
      day: "2026-12-07",
      did: "Wrote the confirmation email and set up the new laptop.",
      next: "Say where to park in the email.",
      updatedAt: instantAt("2026-12-07", 1010, TZ),
    },
    {
      ...ws,
      userId: TEAMMATE_ID,
      day: "2026-12-08",
      did: "The confirmation email says where to park. Read the dispatch board code.",
      next: "Send the email to real patients.",
      blocked: "Need Harbor's logo as a drawing file, not a photo.",
      updatedAt: instantAt("2026-12-08", 1015, TZ),
    },
  ]);
}

/** Before anything is billed, because time on an invoice can't change. */
export async function fillTasks(db: Db, projectId: Context["projectId"]) {
  const booking = projectId("booking");
  const tasks = await db
    .insert(t.tasks)
    .values([
      ...BOOKING_TASKS.map(([name, hours, assignedTo], position) => ({
        ...ws,
        projectId: booking,
        name,
        estimateMinutes: hours * 60,
        assignedTo,
        position,
        doneAt: position === 1 ? instantAt("2026-12-02", 720, TZ) : null,
      })),
      { ...ws, projectId: projectId("dispatch"), name: "Driver calls", assignedTo: DEMO_USER_ID, estimateMinutes: 600 },
      { ...ws, projectId: projectId("brand"), name: "Home page", assignedTo: DEMO_USER_ID, estimateMinutes: 480 },
    ])
    .returning();
  for (const [name, , , words] of BOOKING_TASKS) {
    const task = tasks.find((made) => made.name === name);
    for (const said of words) {
      await db
        .update(t.timeEntries)
        .set({ taskId: task?.id })
        .where(and(eq(t.timeEntries.projectId, booking), like(t.timeEntries.note, said)));
    }
  }
}

async function fillFiles(db: Db, { clientId, projectId }: Context) {
  const file = (name: string, text: string, day: string, over: Partial<typeof t.files.$inferInsert> = {}) => {
    const content = new TextEncoder().encode(text);
    return {
      ...ws,
      uploadedBy: DEMO_USER_ID,
      name,
      contentType: "text/plain",
      content,
      sizeBytes: content.length,
      createdAt: instantAt(day, 700, TZ),
      ...over,
    };
  };
  const files = await db
    .insert(t.files)
    .values([
      file("What we agreed.txt", "Up to 40 hours at $120 an hour. Billed monthly.\n", "2026-11-05", {
        clientId: clientId("harbor"),
      }),
      file("Office hours.txt", "Monday to Thursday, 8 to 5. Friday, 8 to noon.\n", "2026-11-10", {
        clientId: clientId("harbor"),
        projectId: projectId("booking"),
      }),
      file("Text message credits, receipt.txt", "Text message credits\n$45.00, paid by card\n", "2026-12-03"),
    ])
    .returning({ id: t.files.id });
  await db
    .update(t.expenses)
    .set({ receiptId: files[2]?.id })
    .where(eq(t.expenses.description, "Text message credits"));
}
