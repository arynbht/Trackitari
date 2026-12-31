import "server-only";
import { Resend } from "resend";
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
};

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
