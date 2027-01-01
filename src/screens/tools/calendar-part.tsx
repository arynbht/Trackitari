import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CalendarRow } from "@/data/tools";
import { formatDate, localDate } from "@/domain/time";
import { meetingsSaid } from "@/domain/today-words";
import { app, useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { Part, PartActs, PartForm, PartRow, PartRows, wide } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { connectCalendar, forgetCalendar, loadCalendars } from "./connect-actions";
import s from "./connect.module.css";

export function CalendarPart() {
  const { data, problem } = useLoad(loadCalendars);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<CalendarRow | null>(null);
  return (
    <Part title="Calendar" why="A meeting becomes a block when you say so.">
      {data ? <Calendars {...data} onAdd={() => setAdding(true)} onRemove={setRemoving} /> : null}
      <Problem>{problem}</Problem>
      <Dialog open={adding} onClose={() => setAdding(false)} title="Add a calendar">
        <AddCalendar onAdded={() => setAdding(false)} />
      </Dialog>
      <Dialog open={removing !== null} onClose={() => setRemoving(null)} title="Remove this calendar?">
        {removing ? <RemoveCalendar calendar={removing} onClose={() => setRemoving(null)} /> : null}
      </Dialog>
    </Part>
  );
}

type CalendarsProps = {
  calendars: (CalendarRow & { /** Meetings today that aren't over. */ left: number })[];
  timezone: string;
  onAdd: () => void;
  onRemove: (calendar: CalendarRow) => void;
};

function Calendars({ calendars, timezone, onAdd, onRemove }: CalendarsProps) {
  if (!calendars.length) {
    return (
      <PartRows>
        <PartRow name="No calendar yet" says="Works with Google, Outlook and Apple calendars.">
          <Button onClick={onAdd}>Add a calendar</Button>
        </PartRow>
      </PartRows>
    );
  }
  return (
    <>
      <PartRows>
        {calendars.map((calendar) => (
          <PartRow
            key={calendar.id}
            name={<span className={s.name}>{calendar.name}</span>}
            says={
              calendar.problem ? (
                <span className={s.wrong}>{calendar.problem}</span>
              ) : (
                `${lastRead(calendar.readAt, timezone)}${calendar.readAt ? ` ${meetingsSaid(calendar.left)}` : ""}`
              )
            }
            more="An event with a client’s name in it goes to that client."
          >
            <Button aria-label={`Remove ${calendar.name}`} onClick={() => onRemove(calendar)}>
              Remove
            </Button>
          </PartRow>
        ))}
      </PartRows>
      <PartActs>
        <Button onClick={onAdd}>Add another calendar</Button>
      </PartActs>
    </>
  );
}

const ago = (count: number, unit: string) => `Read ${count} ${unit}${count === 1 ? "" : "s"} ago.`;

function lastRead(readAt: Date | null, timezone: string): string {
  if (!readAt) return "Not read yet.";
  const minutes = Math.floor((app().now().getTime() - readAt.getTime()) / 60_000);
  if (minutes < 1) return "Read just now.";
  if (minutes < 60) return ago(minutes, "minute");
  if (minutes < 24 * 60) return ago(Math.floor(minutes / 60), "hour");
  return `Last read on ${formatDate(localDate(readAt, timezone))}.`;
}

/** Aborted when the window the work was started from closes. */
function useClosed() {
  const closing = useRef<AbortController>(null);
  useEffect(() => {
    closing.current = new AbortController();
    return () => closing.current?.abort();
  }, []);
  return () => closing.current!.signal;
}

function AddCalendar({ onAdded }: { onAdded: () => void }) {
  const { run, busy, error } = useAction();
  const closed = useClosed();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = new FormData(event.currentTarget);
    const calendar = { name: typed.get("name") as string, address: typed.get("address") as string };
    const signal = closed();
    run(() => connectCalendar(calendar, signal), onAdded);
  };
  return (
    <form onSubmit={submit} noValidate>
      <PartForm>
        <TextField className={wide} label="Name" name="name" placeholder="Work calendar" autoComplete="off" />
        <TextField
          className={wide}
          label="Address"
          name="address"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          hint="Anyone who has this address can read the calendar. It stays on this computer."
        />
      </PartForm>
      <ul className={s.where}>
        <li>Google: in Settings, choose the calendar and copy “Secret address in iCal format”.</li>
        <li>Outlook: in Settings, open Calendar, then Shared calendars, publish it and copy the ICS link.</li>
        <li>Apple: in Calendar, share the calendar, turn on “Public Calendar” and copy the link.</li>
      </ul>
      <Problem>{error}</Problem>
      <PartActs>
        <Button type="submit" look="main" disabled={busy}>
          Add calendar
        </Button>
        {busy ? <span role="status">Reading the calendar</span> : null}
      </PartActs>
    </form>
  );
}

function RemoveCalendar({ calendar, onClose }: { calendar: CalendarRow; onClose: () => void }) {
  const { run, busy, error } = useAction();
  return (
    <>
      <p className={s.question}>
        <span className={s.name}>{calendar.name}</span> won’t be read any more, and meetings from it that you haven’t
        added stop being suggested. Time you’ve added stays.
      </p>
      <Problem>{error}</Problem>
      <PartActs>
        <Button look="main" disabled={busy} onClick={() => run(() => forgetCalendar(calendar.id), onClose)}>
          Remove calendar
        </Button>
        <Button onClick={onClose}>Keep it</Button>
      </PartActs>
    </>
  );
}
