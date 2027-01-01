import { useEffect, useState } from "react";
import { loadSettings } from "@/data/settings";
import { app, useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { Part, PartRow, PartRows } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { setClaudeCode } from "./connect-actions";
import { report } from "@/data/refusal";

export function SessionPart() {
  const { data: settings, problem } = useLoad(loadSettings);
  const found = useFound();
  const { run, busy, error } = useAction();
  return (
    <Part title="Claude Code" why="Reads when each session ran and in which folder. Never what was said in it.">
      {settings && found.here !== undefined ? (
        <PartRows>
          {found.here ? (
            <Row on={settings.claudeCode} busy={busy} onSet={(on) => run(() => setClaudeCode(on))} />
          ) : (
            <PartRow name="Not on this computer" says="Claude Code wasn't found here." />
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

function Row({ on, busy, onSet }: { on: boolean; busy: boolean; onSet: (on: boolean) => void }) {
  return (
    <PartRow
      name={on ? "On" : "Off"}
      says={on ? "A session goes to its folder’s client." : "Claude Code was found on this computer."}
    >
      <Button disabled={busy} onClick={() => onSet(!on)}>
        {on ? "Turn off" : "Turn on"}
      </Button>
    </PartRow>
  );
}
