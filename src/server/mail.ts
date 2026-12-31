import "server-only";
import { lt, sql } from "drizzle-orm";
import { Resend } from "resend";
import { asService } from "@/db/client";
import { mailCounts } from "@/db/schema";
import { localDate } from "@/domain/time";
import { Refusal } from "./action";
import { now } from "./clock";
import { env } from "./env";

export type Mail = {
  to: string;
  subject: string;
  /** One string per paragraph. */
  paragraphs: string[];
  /** The one thing to press. */
  link: { label: string; url: string };
  fromName: string;
  replyTo?: string;
  /** Resend sends the same key once, however often it is asked. */
  key: string;
  /** Whose email it is, for the daily limit. */
  workspaceId: string;
};

/** Anyone can make a workspace, so nobody can use one to send more than this from our address. */
const MOST_A_DAY = 100;

async function countOne(workspaceId: string): Promise<void> {
  const counted = await asService((tx) =>
    tx
      .insert(mailCounts)
      .values({ workspaceId, day: localDate(now(), "UTC"), sent: 1 })
      .onConflictDoUpdate({
        target: [mailCounts.workspaceId, mailCounts.day],
        set: { sent: sql`${mailCounts.sent} + 1` },
        setWhere: lt(mailCounts.sent, MOST_A_DAY),
      })
      .returning({ sent: mailCounts.sent }),
  );
  if (!counted.length) throw new Refusal(`${MOST_A_DAY} emails have gone out today, which is the most in one day.`);
}

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/\n/g, "<br>");

const html = ({ paragraphs, link }: Mail) =>
  `<div style="font:16px/1.5 system-ui,sans-serif;color:#1c1a17;max-width:34em">${paragraphs
    .map((p) => `<p>${escape(p)}</p>`)
    .join(
      "",
    )}<p><a href="${escape(link.url)}" style="color:#1c1a17;font-weight:600">${escape(link.label)}</a></p></div>`;

/** Sends one email. In the sample workspace nothing leaves the app. Throws when it isn't accepted. */
export async function sendMail(mail: Mail): Promise<void> {
  if (env.demo) return;
  await countOne(mail.workspaceId);
  const from = `${mail.fromName.replace(/["<>\r\n]/g, "")} <${env.mailFrom}>`;
  const { error } = await new Resend(env.resendKey).emails.send(
    {
      from,
      to: mail.to,
      replyTo: mail.replyTo,
      subject: mail.subject.replace(/[\r\n]+/g, " "),
      text: [...mail.paragraphs, `${mail.link.label}: ${mail.link.url}`].join("\n\n"),
      html: html(mail),
    },
    { idempotencyKey: mail.key },
  );
  if (error) throw new Error(`Email was not accepted: ${error.name}`);
}
