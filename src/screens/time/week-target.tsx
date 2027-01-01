import { useState } from "react";
import { z } from "zod";
import { saveDaysOff } from "@/data/target";
import { targetWords, workingDays, type WeekTarget as Target } from "@/domain/target";
import { formatDate, weekStart } from "@/domain/time";
import { action } from "@/ui/app";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { PartActs } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import s from "./week-target.module.css";

const setDaysOff = action(
  z.object({ monday: z.iso.date(), days: z.array(z.iso.date()) }),
  (tx, _me, { monday, days }) => saveDaysOff(tx, monday, days),
);

type Props = { target: Target | null; monday: string; today: string; minutes: number; cents: number; currency: string };

/** How the week stands against what the person wants of it. Nothing for someone who set no target. */
export function WeekTarget({ target, monday, today, currency, ...done }: Props) {
  const [asking, setAsking] = useState(false);
  if (!target) return null;
  const days = workingDays(monday, target.workDays);
  const close = () => setAsking(false);
  return (
    <div className={s.target}>
      <p>{targetWords(target, { monday, ...done }, today, currency)}</p>
      {days.length ? (
        <Button look="text" onClick={() => setAsking(true)}>
          Days off
        </Button>
      ) : null}
      <Dialog
        open={asking}
        onClose={close}
        title={monday === weekStart(today) ? "Days off this week" : `Days off, week of ${formatDate(monday)}`}
      >
        <DaysOffForm monday={monday} days={days} off={target.daysOff} onDone={close} />
      </Dialog>
    </div>
  );
}

type FormProps = { monday: string; days: string[]; off: string[]; onDone: () => void };

function DaysOffForm({ monday, days, off, onDone }: FormProps) {
  const [chosen, setChosen] = useState(off);
  const { run, busy, error } = useAction();
  const toggle = (day: string, isOff: boolean) =>
    setChosen(isOff ? [...chosen, day] : chosen.filter((other) => other !== day));
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        run(() => setDaysOff({ monday, days: chosen }), onDone);
      }}
    >
      <p className={s.why}>A day off takes its share away from your target for the week.</p>
      {days.map((day) => (
        <label key={day} className={s.day}>
          <input
            type="checkbox"
            checked={chosen.includes(day)}
            onChange={(event) => toggle(day, event.target.checked)}
          />
          {formatDate(day, "long")}
        </label>
      ))}
      <Problem>{error}</Problem>
      <PartActs>
        <Button type="submit" look="main" disabled={busy}>
          Save days off
        </Button>
      </PartActs>
    </form>
  );
}
