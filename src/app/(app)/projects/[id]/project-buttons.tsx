"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ProjectSummary } from "@/server/projects";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { start } from "../../_time/actions";
import parts from "../../clients/_parts/parts.module.css";
import { ClientField, ProjectDialog, type ClientChoice } from "../../clients/project-dialog";
import { copyProject, setArchived } from "../actions";
import styles from "./project.module.css";

type Props = {
  project: ProjectSummary;
  clientId: string;
  /** Who a copy can be for. */
  clients: ClientChoice[];
  canManage: boolean;
};

/** What can be done with a whole project, beside its headline. */
export function ProjectButtons({ project, clientId, clients, canManage }: Props) {
  const [open, setOpen] = useState<"timer" | "copy" | "change" | null>(null);
  const { run, busy, error } = useAction();
  const close = () => setOpen(null);
  const { id, name, archived } = project;
  if (archived && !canManage) return null;
  return (
    <div className={parts.acts}>
      {canManage ? (
        <>
          <Button onClick={() => setOpen("copy")}>Copy project</Button>
          <Button onClick={() => setOpen("change")}>Change</Button>
        </>
      ) : null}
      {archived ? (
        <Button look="main" disabled={busy} onClick={() => run(() => setArchived({ id, archived: false }))}>
          Bring it back
        </Button>
      ) : (
        <Button look="main" onClick={() => setOpen("timer")}>
          Start timer
        </Button>
      )}
      <Problem>{error}</Problem>
      <Dialog open={open === "timer"} onClose={close} title={`Start a timer on ${name}`}>
        <TimerForm projectId={id} onDone={close} />
      </Dialog>
      <Dialog open={open === "copy"} onClose={close} title="Copy this project">
        <CopyForm project={project} clientId={clientId} clients={clients} />
      </Dialog>
      <ProjectDialog open={open === "change"} onClose={close} client={clientId} project={project} />
    </div>
  );
}

function TimerForm({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const [note, setNote] = useState("");
  const { run, busy, error } = useAction();
  return (
    <form
      className={parts.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(() => start({ projectId, note }), onDone);
      }}
    >
      <TextField
        label="What you are doing"
        maxLength={2000}
        hint="Your client reads this on the invoice."
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <Problem>{error}</Problem>
      <div>
        <Button look="main" type="submit" disabled={busy}>
          Start timer
        </Button>
      </div>
    </form>
  );
}

function CopyForm({ project, ...props }: Pick<Props, "project" | "clientId" | "clients">) {
  const [name, setName] = useState(`Copy of ${project.name}`.slice(0, 160));
  const [code, setCode] = useState("");
  const [clientId, setClientId] = useState(props.clientId);
  const { run, busy, error } = useAction();
  const router = useRouter();
  return (
    <form
      className={parts.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(
          () => copyProject({ projectId: project.id, clientId, name, code }),
          (id) => router.push(`/projects/${id}` as Route),
        );
      }}
    >
      <p>The copy has the same budget, rates and tasks. Time, costs, files and invoices stay on this one.</p>
      <TextField label="Name" required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} />
      <div className={parts.pair}>
        <ClientField clients={props.clients} value={clientId} onChange={setClientId} />
        <TextField label="Code" maxLength={20} value={code} onChange={(event) => setCode(event.target.value)} />
      </div>
      <Problem>{error}</Problem>
      <div>
        <Button look="main" type="submit" disabled={busy}>
          Copy project
        </Button>
      </div>
    </form>
  );
}

/** At the foot of the page, out of the way of everyday buttons. */
export function ArchiveProject({ id, name }: { id: string; name: string }) {
  const { run, busy, error } = useAction();
  return (
    <section className={styles.archive}>
      <p>Finished with {name}? Archive it, and it leaves the lists. Its time and invoices stay.</p>
      <Problem>{error}</Problem>
      <Button disabled={busy} onClick={() => run(() => setArchived({ id, archived: true }))}>
        Archive project
      </Button>
    </section>
  );
}
