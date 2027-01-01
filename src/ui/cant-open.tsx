import { useEffect, useState } from "react";
import { messageFrom, report } from "@/data/refusal";
import { copyDay } from "@/domain/copies";
import { formatClock, localDate, minuteOfDay } from "@/domain/time";
import type { Backup, Rescue } from "@/native/native";
import { Button } from "./button";
import styles from "./cant-open.module.css";
import { Problem } from "./notice";
import { Part, PartRow, PartRows } from "./part";

type Props = { reason: string; rescue?: Rescue; now?: Date };

/** The one page there is when the data can't be opened. A copy can be put in its place from here. */
export function CantOpen({ reason, rescue, now = new Date() }: Props) {
  const [copies, setCopies] = useState<Backup[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    rescue?.copies().then(setCopies, (error: unknown) => {
      report(error);
      setProblem("Your copies couldn’t be read.");
    });
  }, [rescue]);
  const goBack = async (name: string) => {
    setBusy(true);
    try {
      await rescue?.goBack(name);
    } catch (error) {
      report(error);
      setProblem(messageFrom(error) ?? "That copy couldn’t be opened. Try another.");
    }
    setBusy(false);
  };
  return (
    <main className={styles.page}>
      <div role="alert">
        <h1>Your data couldn’t be opened.</h1>
        <p>{reason}</p>
        <p>Nothing was deleted. Close this window and open Trackitari again.</p>
      </div>
      {copies.length ? (
        <Part
          title="Copies"
          why="If it still won’t open, go back to a copy. The data that won’t open is kept beside it."
        >
          <PartRows>
            {copies.map((copy) => (
              <CopyRow key={copy.name} copy={copy} now={now} busy={busy} onGoBack={() => void goBack(copy.name)} />
            ))}
          </PartRows>
        </Part>
      ) : null}
      <Problem>{problem}</Problem>
    </main>
  );
}

type RowProps = { copy: Backup; now: Date; busy: boolean; onGoBack: () => void };

function CopyRow({ copy: { at, entries }, now, busy, onGoBack }: RowProps) {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const day = copyDay(at, localDate(now, timeZone), timeZone);
  const when = `${day.charAt(0).toUpperCase()}${day.slice(1)}, ${formatClock(minuteOfDay(new Date(at), timeZone), true)}`;
  if (entries === null) return <PartRow name={when} says="This copy couldn’t be opened either." />;
  return (
    <PartRow name={when} says={entries === 1 ? "1 entry" : `${entries} entries`}>
      <Button disabled={busy} aria-label={`Go back to ${when}`} onClick={onGoBack}>
        Go back to this
      </Button>
    </PartRow>
  );
}
