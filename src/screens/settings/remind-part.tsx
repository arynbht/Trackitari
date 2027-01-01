import { useState } from "react";
import type { Settings } from "@/data/settings";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { Part, PartActs } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { saveReminding } from "./actions";
import styles from "./settings.module.css";

const KINDS = [
  ["remindInvoices", "Invoices that are nearly due or late"],
  ["remindMonthEnd", "Hours not billed at the end of the month"],
  ["remindNoTime", "A working day with no time logged"],
] as const;

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type Chosen = Pick<Settings, (typeof KINDS)[number][0] | "workDays">;

/** What the app may remind the person of. "Saved" lasts until something changes. */
export function RemindPart({ settings }: { settings: Settings }) {
  const { remindInvoices, remindMonthEnd, remindNoTime, workDays } = settings;
  const [chosen, setChosen] = useState<Chosen>({ remindInvoices, remindMonthEnd, remindNoTime, workDays });
  const [saved, setSaved] = useState<Chosen | null>(null);
  const { run, busy, error } = useAction();
  const toggleDay = (day: string, works: boolean) =>
    setChosen({ ...chosen, workDays: works ? chosen.workDays + day : chosen.workDays.replace(day, "") });
  return (
    <Part title="Reminders" why="They show on Today and Money. Nothing is sent by itself.">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          run(
            () => saveReminding(chosen),
            () => setSaved(chosen),
          );
        }}
      >
        <fieldset className={styles.checks}>
          <legend>Remind me of</legend>
          {KINDS.map(([kind, label]) => (
            <Check
              key={kind}
              label={label}
              checked={chosen[kind]}
              onChange={(checked) => setChosen({ ...chosen, [kind]: checked })}
            />
          ))}
        </fieldset>
        {chosen.remindNoTime ? (
          <fieldset className={styles.checks}>
            <legend>Days you work</legend>
            <div className={styles.days}>
              {DAYS.map((label, i) => (
                <Check
                  key={label}
                  label={label}
                  checked={chosen.workDays.includes(String(i + 1))}
                  onChange={(works) => toggleDay(String(i + 1), works)}
                />
              ))}
            </div>
          </fieldset>
        ) : null}
        <Problem>{error}</Problem>
        <PartActs>
          <Button type="submit" disabled={busy}>
            Save reminders
          </Button>
          <b role="status">{!error && saved === chosen ? "Saved" : ""}</b>
        </PartActs>
      </form>
    </Part>
  );
}

type CheckProps = { label: string; checked: boolean; onChange: (checked: boolean) => void };

const Check = ({ label, checked, onChange }: CheckProps) => (
  <label>
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    {label}
  </label>
);
