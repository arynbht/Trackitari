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

type Chosen = Pick<Settings, (typeof KINDS)[number][0]>;

/** What the app may remind the person of. "Saved" lasts until something changes. */
export function RemindPart({ settings }: { settings: Settings }) {
  const { remindInvoices, remindMonthEnd, remindNoTime } = settings;
  const [chosen, setChosen] = useState<Chosen>({ remindInvoices, remindMonthEnd, remindNoTime });
  const [saved, setSaved] = useState<Chosen | null>(null);
  const { run, busy, error } = useAction();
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
