"use client";

import Image from "next/image";
import { useState } from "react";
import { formatDate } from "@/domain/time";
import type { App, NewApp } from "@/server/second-step";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { addApp, confirmApp, removeApp } from "./actions";
import styles from "./settings.module.css";

export function SecondStepPart({ apps }: { apps: App[] }) {
  const [adding, setAdding] = useState<NewApp | null>(null);
  const { run, busy, error } = useAction();
  return (
    <section className={styles.part}>
      <h2>Two-step sign-in</h2>
      <div className={styles.form}>
        <p>
          {apps.length
            ? "On. Signing in takes the code from your email and one from your authenticator app."
            : "Off. Anyone who can read your email can sign in as you. Turn this on to also ask for a code from an app on your phone."}
        </p>
        {apps.length === 1 ? (
          <p>
            Add a second device too. If you lose the only one, whoever runs this app has to let you back in from
            Supabase.
          </p>
        ) : null}
        {apps.length ? (
          <ul className={styles.rows}>
            {apps.map((app) => (
              <li key={app.id}>
                <span>
                  <b>Authenticator app</b>
                  <small>Added {formatDate(app.addedAt.slice(0, 10))}</small>
                </span>
                <Button look="text" disabled={busy} onClick={() => run(() => removeApp(app.id))}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        {adding ? (
          <Confirm app={adding} onDone={() => setAdding(null)} />
        ) : (
          <>
            <Problem>{error}</Problem>
            <div className={styles.save}>
              <Button disabled={busy} onClick={() => run(() => addApp(null), setAdding)}>
                {apps.length ? "Add another device" : "Turn on two-step sign-in"}
              </Button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function Confirm({ app, onDone }: { app: NewApp; onDone: () => void }) {
  const [code, setCode] = useState("");
  const { run, busy, error } = useAction();
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        run(() => confirmApp({ id: app.id, code }), onDone);
      }}
    >
      <p>
        Scan this with your authenticator app, then type the six digits it shows. Your other devices are signed out.
      </p>
      <Image className={styles.scan} src={app.picture} alt="A code to scan" width={200} height={200} unoptimized />
      <p>
        Can&apos;t scan it? Type this key into the app: <code className={styles.key}>{app.key}</code>
      </p>
      <TextField
        label="Code from your app"
        inputMode="numeric"
        autoComplete="one-time-code"
        required
        autoFocus
        value={code}
        onChange={(event) => setCode(event.target.value)}
      />
      <Problem>{error}</Problem>
      <div className={styles.save}>
        <Button type="submit" disabled={busy}>
          Turn it on
        </Button>
        <Button look="text" onClick={onDone}>
          Not now
        </Button>
      </div>
    </form>
  );
}
