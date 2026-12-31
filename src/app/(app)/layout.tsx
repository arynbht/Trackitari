import Link from "next/link";
import type { ReactNode } from "react";
import { env } from "@/server/env";
import { requireMember } from "@/server/member";
import styles from "./layout.module.css";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const member = await requireMember();
  return (
    <>
      {children}
      <footer className={styles.footer}>
        <b>{member.workspaceName}</b>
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
    </>
  );
}
