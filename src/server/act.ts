import "server-only";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { automations, clients, invoiceTotals, reminders } from "@/db/schema";
import { formatMoney } from "@/domain/money";
import { ruleOf, sayRule } from "@/domain/rules";
import { daysBetween, formatDate, localDate } from "@/domain/time";
import { Refusal } from "./action";
import { fire, subjectsOf } from "./automations";
import { newClientLink } from "./client-links";
import { env } from "./env";
import { draftInvoice } from "./invoices";
import { sendMail } from "./mail";
import type { Person } from "./people";

type Automation = typeof automations.$inferSelect;
type Subject = Awaited<ReturnType<typeof subjectsOf>>[number];
/** `owner` is who the app acts for while nobody is signed in. */
type Job = { automation: Automation; people: Person[]; owner: Person; now: Date };

/** Runs one switched-on automation: finds what matches, and does its action for each, once. */
export async function runAutomation(tx: Db, automation: Automation, people: Person[], now: Date): Promise<void> {
  const owner = people.find((person) => person.role === "owner");
  const rule = ruleOf(automation);
  if (!owner || !rule) return;
  const job = { automation, people, owner, now };
  const act = { email_reminder: remindClient, notify_me: tellTeam, draft_invoice: draftForClient }[rule.action];
  const subjects = await subjectsOf(tx, automation.workspaceId, automation, now);
  await fire(tx, automation, subjects, (inner, subject) => act(inner, subject, job), now);
}

/** Emails a client about a late invoice. An invoice gets one reminder a day, whatever rules match it. */
async function remindClient(tx: Db, subject: Subject, { owner, now }: Job): Promise<void | "nothing_to_do"> {
  if (!("invoiceId" in subject)) throw new Error("A reminder needs an invoice");
  const { invoiceId, clientId } = subject;
  const [invoice] = await tx.select().from(invoiceTotals).where(eq(invoiceTotals.invoiceId, invoiceId));
  const [client] = await tx.select().from(clients).where(eq(clients.id, clientId));
  if (!invoice?.dueDate || !invoice.currency || !client) throw new Error("The invoice went missing");
  if (!client.email) throw new Refusal(`${client.name} has no email address. Add one on their page.`);
  const daysLate = daysBetween(invoice.dueDate, localDate(now, owner.timezone));
  const first = await tx
    .insert(reminders)
    .values({ workspaceId: owner.workspaceId, invoiceId, daysLate, sentTo: client.email })
    .onConflictDoNothing()
    .returning({ id: reminders.id });
  if (!first.length) return "nothing_to_do";
  const owed = formatMoney(Number(invoice.balanceCents), invoice.currency);
  await sendMail({
    to: client.email,
    fromName: owner.workspaceName,
    replyTo: owner.email,
    subject: `Invoice ${invoice.number} from ${owner.workspaceName} is late, ${owed} due`,
    paragraphs: [
      `Hello ${client.name},`,
      `Invoice ${invoice.number} was due ${formatDate(invoice.dueDate, "long")}, and ${owed} of it is still to pay.`,
      "If the payment is already on its way, thank you, and there is nothing more to do.",
    ],
    link: { label: "See the invoice and pay", url: await newClientLink(tx, owner, clientId, now) },
    key: `reminder/${invoiceId}/${daysLate}`,
    workspaceId: owner.workspaceId,
  });
}

/** Emails whoever runs the workspace, or the person whose timer it is. */
async function tellTeam(_: Db, subject: Subject, { automation, people, owner }: Job): Promise<void> {
  const isFor =
    "userId" in subject ? people.filter((p) => p.userId === subject.userId) : people.filter((p) => p.canManage);
  const [label, path] = "userId" in subject ? ["Open today", "/today"] : ["Open Trackitari", "/money"];
  for (const person of isFor) {
    await sendMail({
      to: person.email,
      fromName: "Trackitari",
      subject: subject.label,
      paragraphs: [`${subject.label}.`, `You asked to be told: ${sayRule(automation, owner.currency)}`],
      link: { label, url: `${env.appUrl}${path}` },
      key: `told/${automation.id}/${subject.key}/${person.userId}`,
      workspaceId: owner.workspaceId,
    });
  }
}

async function draftForClient(tx: Db, subject: Subject, { owner, now }: Job): Promise<void> {
  if (!("clientId" in subject)) throw new Error("A draft needs a client");
  await draftInvoice(tx, owner, subject.clientId, now);
}
