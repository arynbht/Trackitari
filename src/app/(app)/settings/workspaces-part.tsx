"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { openWorkspace, startWorkspace } from "./actions";
import styles from "./settings.module.css";

type Workspace = { id: string; name: string; role: "owner" | "manager" | "member" };

const ROLE = { owner: "You own it", manager: "You manage it", member: "You are on the team" };

export function WorkspacesPart({ mine, open }: { mine: Workspace[]; open: string }) {
  const router = useRouter();
  const [opening, go] = useTransition();
  const [name, setName] = useState("");
  const { run, busy, error } = useAction();
  return (
    <section className={styles.part}>
      <h2>Workspaces</h2>
      <div className={styles.form}>
        <ul className={styles.rows}>
          {mine.map((workspace) => (
            <li key={workspace.id}>
              <span>
                <b>{workspace.name}</b>
                <small>{ROLE[workspace.role]}</small>
              </span>
              {workspace.id === open ? (
                <span>Open now</span>
              ) : (
                <Button disabled={opening} onClick={() => go(() => openWorkspace(workspace.id))}>
                  Open
                </Button>
              )}
            </li>
          ))}
        </ul>
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            run(
              () => startWorkspace(name),
              () => router.push("/today"),
            );
          }}
        >
          <TextField
            label="Start another workspace"
            hint="For a second business. Its clients, time and money are kept apart from this one."
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Problem>{error}</Problem>
          <div className={styles.save}>
            <Button type="submit" disabled={busy || !name.trim()}>
              Start it
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}
