"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { formatDate, formatMinutes } from "@/domain/time";
import type { TimeProject } from "@/server/time";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { sendKept } from "./actions";
import { AddTimeProvider, reach } from "./add-time";
import { EntryDialog, type Editing } from "./entry-dialog";
import { forget, keep, keptFor, useKept, type KeptTime, type Owner } from "./kept-time";
import styles from "./time-keeper.module.css";

const TRY_AGAIN = 20_000;
const LOCK = "trackitari-send-kept-time";

type Sent = { entries: number; minutes: number };

/** Sends what is kept, one after another. Stops at the first that doesn't get through. */
async function sendAll(owner: Owner): Promise<Sent> {
  const sent = { entries: 0, minutes: 0 };
  const waiting = () => keptFor(owner.userId).filter((time) => time.workspaceId === owner.workspaceId && !time.problem);
  for (const { id } of waiting()) {
    // Another tab, or the person, may have dealt with it since.
    const time = waiting().find((kept) => kept.id === id);
    if (!time) continue;
    const { userId, workspaceId, entry } = time;
    const answer = await reach(() => sendKept({ ...entry, newId: id, userId, workspaceId }));
    if (!answer.reached) break;
    if (!answer.result.ok) {
      keep({ ...time, problem: answer.result.error });
      continue;
    }
    // Someone else has signed in since this page opened. It isn't theirs.
    if (!answer.result.data) break;
    forget(id);
    sent.entries += 1;
    sent.minutes += entry.minutes;
  }
  return sent;
}

/** One tab sends at a time. The server takes each piece once in any case, so a browser with no locks is fine. */
async function sendInTurn(owner: Owner): Promise<Sent> {
  const { locks } = navigator as Partial<Navigator>;
  return locks ? locks.request(LOCK, () => sendAll(owner)) : sendAll(owner);
}

type Props = { owner: Owner; projects: TimeProject[]; children: ReactNode };

/**
 * Keeps time that was added with no connection, and sends it when there is one. What is kept is
 * said at the top of every page, and so is what the server refused.
 */
export function TimeKeeper({ owner, projects, children }: Props) {
  const kept = useKept(owner.userId);
  const here = kept.filter((time) => time.workspaceId === owner.workspaceId);
  const waiting = here.filter((time) => !time.problem);
  const { sending, sent, send } = useSending(owner, waiting.length > 0);
  const [editing, setEditing] = useState<Editing | null>(null);

  return (
    <AddTimeProvider owner={owner} projects={projects}>
      <div role="status">
        {kept.length || sent ? (
          <div className={styles.strip}>
            {sent ? (
              <div>
                <p>The {formatMinutes(sent.minutes)} kept on this device is logged now.</p>
              </div>
            ) : null}
            {waiting.length ? (
              <div>
                <p>{waitingWords(waiting)}</p>
                <Button look="text" disabled={sending} onClick={send}>
                  {sending ? "Sending" : "Send now"}
                </Button>
              </div>
            ) : null}
            <Refused times={here.filter((time) => time.problem)} onChange={setEditing} />
            <Elsewhere times={kept.filter((time) => time.workspaceId !== owner.workspaceId)} />
          </div>
        ) : null}
      </div>
      <EntryDialog editing={editing} onClose={() => setEditing(null)} />
      <LeavingDialog kept={kept} userId={owner.userId} />
      {children}
    </AddTimeProvider>
  );
}

/** Sends when the page opens, when the connection is back, and every so often until nothing is left. */
function useSending({ userId, workspaceId, workspaceName }: Owner, isWaiting: boolean) {
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const busy = useRef(false);

  const send = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    try {
      const done = await sendInTurn({ userId, workspaceId, workspaceName });
      if (done.entries) setSent(done);
    } finally {
      busy.current = false;
      setSending(false);
    }
  }, [userId, workspaceId, workspaceName]);

  useEffect(() => {
    if (!isWaiting) return;
    const soon = setTimeout(() => navigator.onLine && void send(), 0);
    const again = setInterval(() => navigator.onLine && void send(), TRY_AGAIN);
    const onOnline = () => void send();
    window.addEventListener("online", onOnline);
    return () => {
      clearTimeout(soon);
      clearInterval(again);
      window.removeEventListener("online", onOnline);
    };
  }, [isWaiting, send]);

  useEffect(() => {
    if (!sent) return;
    const done = setTimeout(() => setSent(null), 8000);
    return () => clearTimeout(done);
  }, [sent]);

  return { sending, sent, send };
}

const said = ({ entry, clientName }: KeptTime) =>
  `${formatMinutes(entry.minutes)}${clientName ? ` for ${clientName}` : ""} on ${formatDate(entry.date)}`;

function waitingWords(times: KeptTime[]): string {
  const [first] = times;
  if (first && times.length === 1) {
    return `${said(first)} is kept on this device, and isn't logged yet. It is sent when you're back online.`;
  }
  const minutes = times.reduce((sum, { entry }) => sum + entry.minutes, 0);
  return `${times.length} pieces of time, ${formatMinutes(minutes)} in all, are kept on this device, and aren't logged yet. They are sent when you're back online.`;
}

function Refused({ times, onChange }: { times: KeptTime[]; onChange: (editing: Editing) => void }) {
  if (!times.length) return null;
  return (
    <ul>
      {times.map((time) => (
        <li key={time.id}>
          <p>
            <b>{said(time)} wasn&apos;t logged.</b> {time.problem}
          </p>
          <Button
            look="text"
            onClick={() => onChange({ kind: "new", date: time.entry.date, draft: { ...time.entry, id: time.id } })}
          >
            Change it
          </Button>
          <Button look="text" onClick={() => forget(time.id)}>
            Throw it away
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** Time typed in another workspace of the same person. It waits until they open that one. */
function Elsewhere({ times }: { times: KeptTime[] }) {
  if (!times.length) return null;
  const minutes = times.reduce((sum, { entry }) => sum + entry.minutes, 0);
  const names = [...new Set(times.map((time) => time.workspaceName))].join(" and ");
  return (
    <div>
      <p>
        {formatMinutes(minutes)} for {names} is kept on this device. It is sent when you open {names}.
      </p>
    </div>
  );
}

type Leaving = { form: HTMLFormElement; button: HTMLElement | null };

/** Signing out clears what is kept, so it asks first when that would lose something. */
function LeavingDialog({ kept, userId }: { kept: KeptTime[]; userId: string }) {
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  useEffect(() => {
    const onSubmit = (event: SubmitEvent) => {
      const form = event.target as HTMLFormElement;
      if (form.getAttribute("action") !== "/sign-out" || !keptFor(userId).length) return;
      // Signing out the other devices leaves this one, and what it keeps, alone.
      if ((event.submitter as HTMLButtonElement | null)?.value === "elsewhere") return;
      event.preventDefault();
      setLeaving({ form, button: event.submitter });
    };
    document.addEventListener("submit", onSubmit, true);
    return () => document.removeEventListener("submit", onSubmit, true);
  }, [userId]);

  const leave = () => {
    for (const { id } of keptFor(userId)) forget(id);
    leaving?.form.requestSubmit(leaving.button);
  };
  const minutes = kept.reduce((sum, { entry }) => sum + entry.minutes, 0);
  return (
    <Dialog open={leaving !== null} onClose={() => setLeaving(null)} title="Some time isn't logged yet">
      <p>
        {formatMinutes(minutes)} is only on this device. Signing out deletes it, so nobody else who uses this device can
        see it.
      </p>
      <div className={styles.leave}>
        <Button look="main" onClick={() => setLeaving(null)}>
          Stay signed in
        </Button>
        <Button look="text" onClick={leave}>
          Delete it and sign out
        </Button>
      </div>
    </Dialog>
  );
}
