import { useState } from "react";
import type { Settings } from "@/data/settings";
import { typedHours } from "@/domain/length";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { Part, PartActs, PartForm } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { typedAmount } from "../clients/project-dialog";
import { saveWeek } from "./actions";
import styles from "./settings.module.css";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** The days the person works, and how much they want of a week. "Saved" lasts until something changes. */
export function WeekPart({ settings }: { settings: Settings }) {
  const { targetMinutes, targetCents, workDays } = settings;
  const [chosen, setChosen] = useState({
    hours: targetMinutes === null ? "" : typedHours(targetMinutes),
    money: typedAmount(targetCents),
    workDays,
  });
  const [saved, setSaved] = useState<typeof chosen | null>(null);
  const { run, busy, error } = useAction();
  const toggleDay = (day: string, works: boolean) =>
    setChosen({ ...chosen, workDays: works ? chosen.workDays + day : chosen.workDays.replace(day, "") });
  return (
    <Part
      title="Your week"
      why="Set a target if you like, in hours, in money or both. Today and Time say how the week stands."
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          run(
            () => saveWeek(chosen),
            () => setSaved(chosen),
          );
        }}
      >
        <PartForm>
          <TextField
            label="Hours you want to work"
            value={chosen.hours}
            hint="Leave it empty for no target."
            onChange={(event) => setChosen({ ...chosen, hours: event.target.value })}
          />
          <TextField
            label="Money you want to earn"
            inputMode="decimal"
            value={chosen.money}
            hint="Hours count at their rate, before tax. Hours for a fixed price don’t."
            onChange={(event) => setChosen({ ...chosen, money: event.target.value })}
          />
        </PartForm>
        <fieldset className={`${styles.checks} ${styles.under}`}>
          <legend>Days you work</legend>
          <div className={styles.days}>
            {DAYS.map((label, i) => (
              <label key={label}>
                <input
                  type="checkbox"
                  checked={chosen.workDays.includes(String(i + 1))}
                  onChange={(event) => toggleDay(String(i + 1), event.target.checked)}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <Problem>{error}</Problem>
        <PartActs>
          <Button type="submit" disabled={busy}>
            Save your week
          </Button>
          <b role="status">{!error && saved === chosen ? "Saved" : ""}</b>
        </PartActs>
      </form>
    </Part>
  );
}
