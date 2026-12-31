"use client";

import { useActionState, useState } from "react";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { checkAppCode, checkCode, sendCode, type SignInState } from "./actions";
import styles from "./sign-in.module.css";

const START: SignInState = { step: "email", email: "", error: null };

/** For someone who chose to sign in with an app as well as their email. */
export function SecondStep({ invite }: { invite: string | null }) {
  const [error, check, checking] = useActionState(checkAppCode, null);
  return (
    <div className={styles.steps}>
      <form action={check} className={styles.steps}>
        <h2 className={styles.heading}>One more code</h2>
        <p>Open your authenticator app and type the six digits it shows for Trackitari.</p>
        <input type="hidden" name="join" value={invite ?? ""} />
        <TextField
          label="Code from your app"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          required
          autoFocus
        />
        <Problem>{error}</Problem>
        <Button look="main" type="submit" disabled={checking}>
          {checking ? "Checking" : "Sign in"}
        </Button>
      </form>
      <form action="/sign-out" method="post">
        <Button look="text" type="submit">
          Use another email
        </Button>
      </form>
    </div>
  );
}

export function SignInForm({ invite }: { invite: string | null }) {
  const [again, setAgain] = useState(0);
  return <Steps key={again} invite={invite} startOver={() => setAgain((n) => n + 1)} />;
}

function Steps({ invite, startOver }: { invite: string | null; startOver: () => void }) {
  const [sent, send, sending] = useActionState(sendCode, START);
  const [checked, check, checking] = useActionState(checkCode, START);

  if (sent.step === "email") {
    return (
      <form action={send} className={styles.steps}>
        <h2 className={styles.heading}>{invite ? "Sign in to join the team" : "Sign in"}</h2>
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          autoFocus
          defaultValue={sent.email}
        />
        <Problem>{sent.error}</Problem>
        <Button look="main" type="submit" disabled={sending}>
          {sending ? "Sending your code" : "Email me a code"}
        </Button>
        <p className={styles.small}>
          {invite ? "Use the address the invite was sent to. " : ""}New here? The same code makes your account. There is
          no password to remember.
        </p>
      </form>
    );
  }
  return (
    <form action={check} className={styles.steps}>
      <h2 className={styles.heading}>Check your email</h2>
      <p>We sent a six-digit code to {sent.email}. It works for ten minutes.</p>
      <input type="hidden" name="email" value={sent.email} />
      <input type="hidden" name="join" value={invite ?? ""} />
      <TextField
        label="Code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9 ]{6,7}"
        required
        autoFocus
      />
      <Problem>{checked.error}</Problem>
      <Button look="main" type="submit" disabled={checking}>
        {checking ? "Checking" : "Sign in"}
      </Button>
      <Button look="text" onClick={startOver}>
        Use another email
      </Button>
    </form>
  );
}
