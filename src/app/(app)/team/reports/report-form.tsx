"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { DailyReport } from "@/server/daily-reports";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { save } from "./actions";
import styles from "./reports.module.css";

type Said = Pick<DailyReport, "did" | "next" | "blocked">;

type Props = {
  day: string;
  mine: Said | null;
  /** The day's own logged time in words, offered as a start and never saved by itself. */
  logged: string;
};

const PARTS = [
  ["did", "What you did"],
  ["next", "What is next"],
  ["blocked", "What is in your way"],
] as const;

const MOST_LETTERS = 4000;

export function ReportForm({ day, mine, logged }: Props) {
  const [said, setSaid] = useState<Said>({
    did: mine?.did ?? "",
    next: mine?.next ?? "",
    blocked: mine?.blocked ?? "",
  });
  const [saved, setSaved] = useState(false);
  const { run, busy, error } = useAction();
  const change = (part: Partial<Said>) => {
    setSaved(false);
    setSaid({ ...said, ...part });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(
      () => save({ day, ...said }),
      () => setSaved(true),
    );
  };
  const start = () => change({ did: [said.did.trim(), logged].filter(Boolean).join("\n") });
  return (
    <form className={styles.form} noValidate onSubmit={submit}>
      {PARTS.map(([part, label]) => (
        <Part key={part} label={label} value={said[part]} onChange={(text) => change({ [part]: text })}>
          {part === "did" && logged && !said.did.includes(logged) ? (
            <Button look="text" onClick={start}>
              Start from your logged time
            </Button>
          ) : null}
        </Part>
      ))}
      <Problem>{error}</Problem>
      <div className={styles.save}>
        <Button type="submit" look="main" disabled={busy}>
          {mine ? "Save changes" : "Save report"}
        </Button>
        <span role="status">
          {saved ? "Saved." : "You and whoever runs the workspace can read it once it is saved."}
        </span>
      </div>
    </form>
  );
}

type PartProps = { label: string; value: string; onChange: (text: string) => void; children: ReactNode };

function Part({ label, value, onChange, children }: PartProps) {
  const id = useId();
  const lines = Math.min(10, Math.max(4, value.split("\n").length + 1));
  return (
    <div className={styles.part}>
      <div>
        <label htmlFor={id}>{label}</label>
        {children}
      </div>
      <textarea
        id={id}
        rows={lines}
        maxLength={MOST_LETTERS}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
