import { useEffect, useState } from "react";
import { app, useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Empty, Problem } from "@/ui/notice";
import { Outside } from "@/ui/outside";
import { Part, PartActs } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { addFolders, chooseFor, loadTools } from "./folder-actions";
import { FolderRows } from "./folder-rows";
import s from "./tools.module.css";

export function FolderPart() {
  const { data, problem } = useLoad(loadTools);
  const { run, busy, error } = useAction();
  return (
    <Part title="Project folders" why="Reads when you committed and the message. Never your code.">
      <Problem>{problem}</Problem>
      <GitCheck />
      {data?.folders.length ? (
        <FolderRows facts={data} busy={busy} onChoose={(id, choice) => run(() => chooseFor({ id, choice }))} />
      ) : null}
      {data && !data.folders.length ? <Empty>No project folders yet.</Empty> : null}
      <PartActs>
        <Button disabled={busy} onClick={() => run(addFolders)}>
          Add folders
        </Button>
      </PartActs>
      <div className={s.outcome}>
        <Problem>{error}</Problem>
      </div>
    </Part>
  );
}

/** Says something only when commits can't be read at all. */
function GitCheck() {
  const [git, setGit] = useState<boolean>();
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    app()
      .tools()
      .then(
        (found) => setGit(found.git),
        (error: unknown) => setProblem(`Couldn't check whether Git is on this computer. ${String(error)}`),
      );
  }, []);
  if (git !== false) return <Problem>{problem}</Problem>;
  return (
    <div className={s.noGit}>
      Git isn't on this computer, so no commits can be read. You can get it from{" "}
      <Outside href="https://git-scm.com">git-scm.com</Outside>.
    </div>
  );
}
