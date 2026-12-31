"use client";

import { useState, useTransition } from "react";
import type { ProjectSummary } from "@/server/projects";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { linkRepo, saveProject, unlinkRepo } from "./actions";
import styles from "./client.module.css";

type Props = { open: boolean; onClose: () => void; clientId: string; project?: ProjectSummary };

/** Adds a project, or changes `project` and its repositories when one is given. */
export function ProjectDialog({ open, onClose, clientId, project }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title={project ? "Change this project" : "Add a project"}>
      <ProjectForm clientId={clientId} project={project} onDone={onClose} />
      {project ? <Repositories project={project} /> : null}
    </Dialog>
  );
}

function ProjectForm({
  clientId,
  project,
  onDone,
}: {
  clientId: string;
  project?: ProjectSummary;
  onDone: () => void;
}) {
  const [fields, setFields] = useState(() => ({
    name: project?.name ?? "",
    rate: project?.rateCents == null ? "" : String(project.rateCents / 100),
    budgetHours: project?.budgetMinutes == null ? "" : String(Math.round((project.budgetMinutes / 60) * 100) / 100),
    billable: project?.billable ?? true,
  }));
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const field = (name: "name" | "rate" | "budgetHours") => ({
    value: fields[name],
    onChange: (event: { target: { value: string } }) => setFields({ ...fields, [name]: event.target.value }),
  });

  const save = () =>
    startSaving(async () => {
      const result = await saveProject({ id: project?.id ?? null, clientId, ...fields });
      if (result.ok) onDone();
      else setError(result.error);
    });

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <TextField label="Name" required maxLength={160} {...field("name")} />
      <div className={styles.pair}>
        <TextField label="Hourly rate" inputMode="decimal" {...field("rate")} />
        <TextField label="Budget in hours" inputMode="decimal" {...field("budgetHours")} />
      </div>
      <p className={styles.aside}>
        Leave the rate empty to use the client&apos;s, and the budget empty for none.
        {project ? " Time already logged keeps its rate, and stays billable or not as it was." : null}
      </p>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={fields.billable}
          onChange={(event) => setFields({ ...fields, billable: event.target.checked })}
        />
        Billable
      </label>
      <Problem>{error}</Problem>
      <div>
        <Button look="main" type="submit" disabled={saving}>
          {project ? "Save project" : "Add project"}
        </Button>
      </div>
    </form>
  );
}

function Repositories({ project }: { project: ProjectSummary }) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const change = (action: typeof linkRepo, fullName: string, done?: () => void) =>
    startSaving(async () => {
      const result = await action({ projectId: project.id, fullName });
      setError(result.ok ? null : result.error);
      if (result.ok) done?.();
    });

  return (
    <section className={styles.repos}>
      <h3>Repositories</h3>
      {project.repos.length ? (
        <ul>
          {project.repos.map((name) => (
            <li key={name}>
              <span>{name}</span>
              <Button
                look="text"
                aria-label={`Unlink ${name}`}
                disabled={saving}
                onClick={() => change(unlinkRepo, name)}
              >
                Unlink
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className={styles.form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          change(linkRepo, typed, () => setTyped(""));
        }}
      >
        <TextField
          label="Repository"
          hint="As owner/name, or its github.com address."
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        <Problem>{error}</Problem>
        <div>
          <Button type="submit" disabled={saving}>
            Link repository
          </Button>
        </div>
      </form>
    </section>
  );
}
