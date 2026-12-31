"use client";

import { useState } from "react";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { connectCalendar, disconnectCalendar, readCalendar } from "./actions";
import styles from "./connections.module.css";
import { Part } from "./part";

type Props = { calendar: { host: string; problem: string; read: string | null } | null; minutes: number };

export function CalendarPart({ calendar, minutes }: Props) {
  const [address, setAddress] = useState("");
  const { run, busy, error } = useAction();
  const read = () => run(() => readCalendar(null));
  return (
    <Part title="Calendar" minutes={minutes}>
      <p>
        Meetings that name one of your clients show up on the day. Everything else on your calendar is skipped and never
        saved.
      </p>
      {calendar ? (
        <>
          <p>
            <b>{serviceOf(calendar.host)}</b> is connected{calendar.read ? `, read ${calendar.read}` : ""}.
          </p>
          <Problem>{error ?? (calendar.problem || null)}</Problem>
          <div className={styles.actions}>
            <Button disabled={busy} onClick={read}>
              {busy ? "Reading" : "Read it now"}
            </Button>
            <Button look="text" disabled={busy} onClick={() => run(() => disconnectCalendar(null))}>
              Disconnect
            </Button>
          </div>
        </>
      ) : (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            run(
              () => connectCalendar(address),
              () => {
                setAddress("");
                read();
              },
            );
          }}
        >
          <TextField
            label="Your calendar's secret address"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            required
            hint="In Google Calendar: Settings, your calendar, Secret address in iCal format. Outlook and iCloud have one too."
          />
          <Problem>{error}</Problem>
          <Button look="main" type="submit" disabled={busy}>
            {busy ? "Connecting" : "Connect calendar"}
          </Button>
        </form>
      )}
    </Part>
  );
}

function serviceOf(host: string): string {
  if (host.includes("google")) return "Google Calendar";
  return host.includes("icloud") ? "iCloud Calendar" : "Outlook";
}
