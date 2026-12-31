import Link from "next/link";
import type { ReactNode } from "react";
import { env } from "@/server/env";
import { asUser } from "@/db/client";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { timeProjects } from "@/server/time";
import { workspacesOf } from "@/server/workspaces";
import { BarToolsProvider } from "@/ui/bar-tools";
import { FindBox } from "./_find/find-box";
import { NewMenu } from "./_find/new-menu";
import { WorkspaceSwitch } from "./_find/workspace-switch";
import { TimeKeeper } from "./_time/time-keeper";
import styles from "./layout.module.css";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const member = await requireMember();
  const { userId, workspaceId, workspaceName } = member;
  const { projects, workspaces } = await asUser(userId, async (tx) => ({
    projects: await timeProjects(tx, member),
    workspaces: await workspacesOf(tx, userId),
  }));
  const who = projects[0]?.clientName.split(" ")[0] ?? "a client";
  const tools = (
    <>
      <FindBox example={`45m call with ${who} at 2`} />
      <NewMenu today={localDate(now(), member.timezone)} canManage={member.canManage} />
    </>
  );
  return (
    <BarToolsProvider tools={tools}>
      <TimeKeeper owner={{ userId, workspaceId, workspaceName }} projects={projects}>
        {children}
      </TimeKeeper>
      <footer className={styles.footer}>
        {workspaces.length > 1 ? (
          <WorkspaceSwitch mine={workspaces} open={workspaceId} />
        ) : (
          <b>{workspaceName}</b>
        )}
        <Link href="/settings">Settings</Link>
        <Link href="/connections">Connections</Link>
        <Link href="/team">Team</Link>
        {member.canManage ? <Link href="/import">Import</Link> : null}
        {member.canManage ? <Link href="/automations">Automations</Link> : null}
        {env.demo ? (
          <form action="/demo/reset" method="post">
            <span>Sample data, kept until the app restarts.</span>
            <button type="submit">Start over</button>
          </form>
        ) : (
          <form action="/sign-out" method="post">
            <span>{member.email}</span>
            <button type="submit">Sign out</button>
          </form>
        )}
      </footer>
    </BarToolsProvider>
  );
}
