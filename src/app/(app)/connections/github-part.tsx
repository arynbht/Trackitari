"use client";

import Link from "next/link";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { checkGitHub } from "./actions";
import styles from "./connections.module.css";
import { Part } from "./part";

type Repo = { fullName: string; clientName: string; color: string; connected: boolean; read: string | null };

type Props = {
  repos: Repo[];
  githubLogin: string;
  minutes: number;
  canManage: boolean;
  setUp: "yes" | "no" | "sample";
  installUrl: string | null;
  answer: "connected" | "failed" | null;
};

export function GitHubPart({ repos, githubLogin, minutes, canManage, setUp, installUrl, answer }: Props) {
  const { run, busy, error } = useAction();
  const waiting = repos.filter((repo) => !repo.connected);
  const canConnect = setUp === "yes" && canManage && repos.length > 0;
  return (
    <Part title="GitHub" minutes={minutes}>
      <p>
        Your commits to a client&apos;s repository become time on the day you made them, with a note of what you did.
        You decide what to add.
      </p>
      {githubLogin ? null : (
        <p className={styles.todo}>
          <Link href="/settings">Add your GitHub name in Settings</Link>, so your commits are known to be yours.
        </p>
      )}
      {repos.length ? (
        <ul className={styles.rows}>
          {repos.map((repo) => (
            <li key={repo.fullName}>
              <i style={{ background: `var(--${repo.color})` }} />
              <span>
                <b>{repo.fullName}</b>
                <small>{repo.clientName}</small>
              </span>
              <span className={styles.state}>{stateOf(repo, setUp)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.todo}>
          <Link href="/clients">Open a client</Link> and add a repository to one of its projects first.
        </p>
      )}
      {answer === "failed" ? <Problem>GitHub didn&apos;t finish connecting. Try again.</Problem> : null}
      {answer === "connected" && waiting.length && installUrl ? (
        <p role="status" className={styles.todo}>
          GitHub won&apos;t let Trackitari read {waiting.map((repo) => repo.fullName).join(", ")} yet.{" "}
          <a href={installUrl}>Allow it on GitHub</a>, then connect again.
        </p>
      ) : null}
      <Problem>{error}</Problem>
      {setUp === "no" ? <p>GitHub isn&apos;t set up on this server yet. The README says how.</p> : null}
      {canConnect ? (
        <div className={styles.actions}>
          {waiting.length ? (
            // A plain link: it leaves the app, and it must not be fetched ahead of the click.
            <a className={styles.go} href="/api/github/connect">
              Connect GitHub
            </a>
          ) : null}
          {waiting.length < repos.length ? (
            <Button disabled={busy} onClick={() => run(() => checkGitHub(null))}>
              {busy ? "Checking" : "Check now"}
            </Button>
          ) : null}
        </div>
      ) : null}
    </Part>
  );
}

function stateOf({ connected, read }: Repo, setUp: Props["setUp"]): string {
  if (setUp === "sample") return "Sample commits";
  if (!connected) return "Not connected";
  return read ? `Read ${read}` : "Connected";
}
