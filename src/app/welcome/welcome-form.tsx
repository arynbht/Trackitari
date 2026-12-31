"use client";

import { useActionState } from "react";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import styles from "../sign-in/sign-in.module.css";
import { createWorkspace } from "./actions";

export function WelcomeForm() {
  const [error, create, saving] = useActionState(createWorkspace, null);
  const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <form
      action={(form) => {
        form.set("timezone", timezone());
        create(form);
      }}
      className={styles.steps}
    >
      <TextField label="Your name" name="name" autoComplete="name" required autoFocus maxLength={120} />
      <TextField
        label="Business name"
        name="workspace"
        autoComplete="organization"
        required
        maxLength={120}
        hint="It goes on your invoices. You can change it later."
      />
      <Problem>{error}</Problem>
      <Button look="main" type="submit" disabled={saving}>
        {saving ? "Setting up" : "Start tracking"}
      </Button>
    </form>
  );
}
