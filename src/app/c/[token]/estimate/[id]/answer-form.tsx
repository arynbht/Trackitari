"use client";

import { useActionState } from "react";
import { Button } from "@/ui/button";
import styles from "../../client.module.css";
import { answer } from "./actions";

export function AnswerForm({ token, id, amount }: { token: string; id: string; amount: string }) {
  const [error, send, sending] = useActionState(answer.bind(null, token, id), null);
  return (
    <form action={send} className={styles.answer}>
      <div>
        <Button look="main" type="submit" name="answer" value="yes" disabled={sending}>
          Yes, go ahead for {amount}
        </Button>
        <Button type="submit" name="answer" value="no" disabled={sending}>
          No thanks
        </Button>
      </div>
      <small role={error ? "alert" : undefined}>
        {error ?? "You can answer once, so ask first if anything is unclear."}
      </small>
    </form>
  );
}
