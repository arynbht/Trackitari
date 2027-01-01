import { useEffect, useState } from "react";
import { sessionsSaid } from "@/domain/today-words";
import { app, useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { Part, PartRow, PartRows } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { loadSessions, setClaudeCode } from "./connect-actions";
import s from "./connect.module.css";
import { report } from "@/data/refusal";

export function SessionPart() {
  const { data, problem } = useLoad(loadSessions);
  const found = useFound();
  const { run, busy, error } = useAction();
  return (
    <Part title="Claude Code" why="Reads when each session ran and in which folder. Never what was said in it.">
      {data && found.here !== undefined ? (
        <PartRows>
          {found.here ? (
            <Row {...data} busy={busy} onSet={(on) => run(() => setClaudeCode(on))} />
          ) : (
            <PartRow name="Not on this computer" says="Claude Code wasn’t found here." />
          )}
        </PartRows>
      ) : null}
      <Problem>{error ?? found.problem ?? problem}</Problem>
    </Part>
  );
}

/** Whether Claude Code is on this computer. Undefined until the computer has answered. */
function useFound() {
  const [found, setFound] = useState<{ here?: boolean; problem?: string }>({});
  useEffect(() => {
    app()
      .tools()
      .then(
        ({ claudeCode }) => setFound({ here: claudeCode }),
        (error: unknown) => {
          report(error);
          setFound({ problem: "Claude Code couldn't be looked for. Try again." });
        },
      );
  }, []);
  return found;
}

type RowProps = {
  on: boolean;
  /** Why it couldn't be read, or empty. */ problem: string;
  places: string[];
  busy: boolean;
  onSet: (on: boolean) => void;
};

const Says = ({ problem, places }: { problem: string; places: string[] }) =>
  problem ? <span className={s.wrong}>{problem}</span> : sessionsSaid(places);

function Row({ on, problem, places, busy, onSet }: RowProps) {
  return (
    <PartRow
      name={on ? "On" : "Off"}
      says={on ? <Says problem={problem} places={places} /> : "Claude Code was found on this computer."}
      more={on ? "A session goes to its folder’s client." : undefined}
    >
      <Button disabled={busy} onClick={() => onSet(!on)}>
        {on ? "Turn off" : "Turn on"}
      </Button>
    </PartRow>
  );
}
