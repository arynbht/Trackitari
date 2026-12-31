"use client";

import { useActionState } from "react";
import styles from "@/app/sign-in/sign-in.module.css";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { join } from "./actions";

/** Joining is a button, so a mail program that opens every link can't use up the invite. */
export function JoinForm({ token, email, named }: { token: string; email: string; named: boolean }) {
  const [error, accept, joining] = useActionState(join.bind(null, token), null);
  return (
    <form action={accept} className={styles.steps}>
      <p>You are signed in as {email}.</p>
      {named ? null : (
        <TextField label="Your name" name="name" autoComplete="name" required autoFocus maxLength={120} />
      )}
      <Problem>{error}</Problem>
      <Button look="main" type="submit" disabled={joining}>
        {joining ? "Joining" : "Join the team"}
      </Button>
    </form>
  );
}
