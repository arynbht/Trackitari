"use client";

import { useState } from "react";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import parts from "../../clients/_parts/parts.module.css";
import { Section } from "../../clients/_parts/section";
import { linkRepo, unlinkRepo } from "../actions";

type Props = { projectId: string; repos: string[]; canManage: boolean };

/** The repositories whose commits are suggested as time on this project. */
export function Repositories({ projectId, repos, canManage }: Props) {
  const [open, setOpen] = useState(false);
  const { run, busy, error } = useAction();
  return (
    <Section
      title="Fills itself in from"
      action={
        canManage ? (
          <Button look="text" aria-label="Add a repository" onClick={() => setOpen(true)}>
            Add
          </Button>
        ) : null
      }
    >
      <Problem>{error}</Problem>
      {repos.length ? (
        <ul>
          {repos.map((name) => (
            <li key={name} className={parts.line}>
              <a href={`https://github.com/${name}`} target="_blank" rel="noreferrer">
                {name}
              </a>
              {canManage ? (
                <Button
                  look="text"
                  aria-label={`Unlink ${name}`}
                  disabled={busy}
                  onClick={() => run(() => unlinkRepo({ projectId, fullName: name }))}
                >
                  Unlink
                </Button>
              ) : (
                <span>GitHub</span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className={parts.none}>No repository is linked, so commits don&apos;t show up here as time.</p>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="Link a repository">
        <RepoForm projectId={projectId} onDone={() => setOpen(false)} />
      </Dialog>
    </Section>
  );
}

function RepoForm({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const [fullName, setFullName] = useState("");
  const { run, busy, error } = useAction();
  return (
    <form
      className={parts.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(() => linkRepo({ projectId, fullName }), onDone);
      }}
    >
      <TextField
        label="Repository"
        hint="As owner/name, or its github.com address."
        value={fullName}
        onChange={(event) => setFullName(event.target.value)}
      />
      <Problem>{error}</Problem>
      <div>
        <Button look="main" type="submit" disabled={busy}>
          Link repository
        </Button>
      </div>
    </form>
  );
}
