import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { formatMinutes, localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { connectionsOf } from "@/server/connections";
import { env } from "@/server/env";
import { installUrl } from "@/server/github/api";
import { requireMember } from "@/server/member";
import { PageTop } from "@/ui/page-top";
import { CalendarPart } from "./calendar-part";
import { ClaudeCodePart } from "./claude-code-part";
import { GitHubPart } from "./github-part";
import { Receipts } from "./receipts";

export const metadata: Metadata = { title: "Connections" };

export default async function ConnectionsPage({ searchParams }: PageProps<"/connections">) {
  const member = await requireMember();
  const at = now();
  const monthStart = `${localDate(at, member.timezone).slice(0, 7)}-01`;
  const found = await asUser(member.userId, (tx) => connectionsOf(tx, member, monthStart));
  const { github, calendar, claudeCode } = found.minutes;
  const total = github + calendar + claudeCode;
  const answer = (await searchParams).github;
  return (
    <main>
      <PageTop
        here="/connections"
        title={total ? `${formatMinutes(total)} of this month filled itself in.` : "Let your day fill itself in."}
      />
      <GitHubPart
        repos={found.repos.map(({ lastSyncedAt, ...repo }) => ({ ...repo, read: ago(lastSyncedAt, at) }))}
        githubLogin={found.githubLogin}
        minutes={github}
        canManage={member.canManage}
        setUp={env.demo ? "sample" : env.github ? "yes" : "no"}
        installUrl={env.github ? installUrl() : null}
        answer={answer === "connected" || answer === "failed" ? answer : null}
      />
      <CalendarPart
        calendar={
          found.calendar && {
            host: found.calendar.host,
            problem: found.calendar.problem,
            read: ago(found.calendar.lastSyncedAt, at),
          }
        }
        minutes={calendar}
      />
      <ClaudeCodePart
        devices={found.devices.map(({ id, name, lastUsedAt }) => ({ id, name, heard: ago(lastUsedAt, at) }))}
        minutes={claudeCode}
      />
      <Receipts member={member} />
    </main>
  );
}

/** How long ago, in the words a person would use, or null for never. */
function ago(moment: Date | null, at: Date): string | null {
  if (!moment) return null;
  const minutes = Math.floor((at.getTime() - moment.getTime()) / 60_000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  return `${Math.floor(hours / 24)} days ago`;
}
