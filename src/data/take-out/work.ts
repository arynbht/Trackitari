import { and, asc, eq, isNull } from "drizzle-orm";
import { blockAmount } from "@/domain/day";
import { formatMinutes, minuteOfDay } from "@/domain/time";
import type { ZipFile } from "@/domain/zip";
import type { Tx } from "../db";
import type { Me } from "../me";
import { clients, contacts, invoiceLines, invoices, notes, projects, tasks, timeEntries } from "../schema";
import { isBilled } from "../unbilled";
import { dayIn, hours, money, sheet, yesNo } from "./sheet";

/** Clients with who works there and what was written down, their projects, and the time on them. */
export const workSheets = async (tx: Tx, me: Me): Promise<ZipFile[]> => [
  await clientSheet(tx, me),
  await contactSheet(tx),
  await noteSheet(tx, me),
  await projectSheet(tx, me),
  await taskSheet(tx, me),
  await timeSheet(tx, me),
];

async function clientSheet(tx: Tx, { currency, timezone }: Me) {
  const day = dayIn(timezone);
  const rows = await tx.select().from(clients).orderBy(asc(clients.name));
  return sheet(
    "Clients",
    [
      ["Name", (client) => client.name],
      ["Email", (client) => client.email],
      ["Address", (client) => client.address],
      [`Hourly rate (${currency})`, (client) => money(client.rateCents)],
      ["Days to pay", (client) => String(client.paymentTermsDays ?? "")],
      ["Rounded up to minutes", (client) => String(client.roundMinutes ?? "")],
      ["Wants a note", (client) => yesNo(client.noteRequired)],
      ["Added", (client) => day(client.createdAt)],
      ["Archived", (client) => day(client.archivedAt)],
    ],
    rows,
  );
}

async function contactSheet(tx: Tx) {
  const rows = await tx
    .select({ client: clients.name, contact: contacts })
    .from(contacts)
    .innerJoin(clients, eq(clients.id, contacts.clientId))
    .orderBy(asc(clients.name), asc(contacts.name));
  return sheet(
    "Contacts",
    [
      ["Client", ({ client }) => client],
      ["Name", ({ contact }) => contact.name],
      ["Role", ({ contact }) => contact.role],
      ["Email", ({ contact }) => contact.email],
      ["Phone", ({ contact }) => contact.phone],
    ],
    rows,
  );
}

async function noteSheet(tx: Tx, { timezone }: Me) {
  const rows = await tx
    .select({ client: clients.name, project: projects.name, note: notes })
    .from(notes)
    .innerJoin(clients, eq(clients.id, notes.clientId))
    .leftJoin(projects, eq(projects.id, notes.projectId))
    .orderBy(asc(notes.createdAt));
  return sheet(
    "Notes",
    [
      ["Date", ({ note }) => dayIn(timezone)(note.createdAt)],
      ["Client", ({ client }) => client],
      ["Project", ({ project }) => project ?? ""],
      ["Note", ({ note }) => note.body],
    ],
    rows,
  );
}

async function projectSheet(tx: Tx, { currency, timezone }: Me) {
  const day = dayIn(timezone);
  const rows = await tx
    .select({ client: clients.name, project: projects })
    .from(projects)
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .orderBy(asc(clients.name), asc(projects.name));
  return sheet(
    "Projects",
    [
      ["Client", ({ client }) => client],
      ["Project", ({ project }) => project.name],
      ["Code", ({ project }) => project.code],
      ["Billable", ({ project }) => yesNo(project.billable)],
      [`Hourly rate (${currency})`, ({ project }) => money(project.rateCents)],
      [`Fixed price (${currency})`, ({ project }) => money(project.fixedCents)],
      ["Starts", ({ project }) => project.startsOn ?? ""],
      ["Budget hours", ({ project }) => hours(project.budgetMinutes)],
      [`Budget (${currency})`, ({ project }) => money(project.budgetCents)],
      ["Budget is for", ({ project }) => (project.budgetEvery === "month" ? "Each month" : "The whole project")],
      ["Added", ({ project }) => day(project.createdAt)],
      ["Archived", ({ project }) => day(project.archivedAt)],
    ],
    rows,
  );
}

async function taskSheet(tx: Tx, { timezone }: Me) {
  const rows = await tx
    .select({ client: clients.name, project: projects.name, task: tasks })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .orderBy(asc(clients.name), asc(projects.name), asc(tasks.position));
  return sheet(
    "Tasks",
    [
      ["Client", ({ client }) => client],
      ["Project", ({ project }) => project],
      ["Task", ({ task }) => task.name],
      ["Hours it should take", ({ task }) => hours(task.estimateMinutes)],
      ["Done", ({ task }) => dayIn(timezone)(task.doneAt)],
    ],
    rows,
  );
}

/** Its headings are ones the page for old hours knows, so the file can be brought in again. */
async function timeSheet(tx: Tx, { currency, timezone }: Me) {
  const onInvoice = tx
    .select({ entryId: invoiceLines.timeEntryId, printedNumber: invoices.printedNumber })
    .from(invoiceLines)
    .innerJoin(invoices, and(eq(invoices.id, invoiceLines.invoiceId), isNull(invoices.voidedAt)))
    .as("on_invoice");
  const rows = await tx
    .select({
      entry: timeEntries,
      client: clients.name,
      project: projects.name,
      task: tasks.name,
      billed: isBilled,
      invoice: onInvoice.printedNumber,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .leftJoin(onInvoice, eq(onInvoice.entryId, timeEntries.id))
    .orderBy(asc(timeEntries.workDate), asc(timeEntries.startedAt), asc(timeEntries.createdAt));
  const clock = (moment: Date | null) => (moment ? formatMinutes(minuteOfDay(moment, timezone)) : "");
  return sheet(
    "Time",
    [
      ["Date", ({ entry }) => entry.workDate],
      ["Start time", ({ entry }) => clock(entry.startedAt)],
      ["End time", ({ entry }) => clock(entry.endedAt)],
      ["Client", ({ client }) => client],
      ["Project", ({ project }) => project],
      ["Task", ({ task }) => task ?? ""],
      ["Note", ({ entry }) => entry.note],
      ["Hours", ({ entry }) => hours(entry.minutes)],
      ["Hours charged", ({ entry }) => hours(entry.chargeMinutes)],
      [`Rate (${currency})`, ({ entry }) => (entry.billable ? money(entry.rateCents) : "")],
      [
        `Amount (${currency})`,
        ({ entry: { billable, chargeMinutes, rateCents } }) =>
          billable && chargeMinutes !== null ? money(blockAmount({ chargeMinutes, rateCents })) : "",
      ],
      ["Billable", ({ entry }) => yesNo(entry.billable)],
      ["Invoiced", ({ billed }) => yesNo(billed)],
      ["Invoice", ({ invoice }) => invoice ?? ""],
    ],
    rows,
  );
}
