import { report } from "@/data/refusal";
import { useEffect, useState } from "react";
import { app, useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { Outside } from "@/ui/outside";
import { Part, PartActs, PartRow, PartRows } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { addFolders, chooseFor, COMING, loadTools, type ComingClient } from "./folder-actions";
import { FolderRows } from "./folder-rows";
import s from "./tools.module.css";

export function FolderPart({ coming }: { coming?: ComingClient }) {
  const { data, problem } = useLoad(loadTools);
  const { run, busy, error } = useAction();
  const choose = (id: string, choice: string) => {
    const others = coming?.folderIds.filter((other) => other !== id) ?? [];
    coming?.onChange(choice === COMING ? [...others, id] : others);
    if (choice !== COMING) run(() => chooseFor({ id, choice }));
  };
  const add = (
    <Button disabled={busy} onClick={() => run(addFolders)}>
      Add folders
    </Button>
  );
  return (
    <Part title="Project folders" why="Reads when you committed and the message. Never your code.">
      <Problem>{problem}</Problem>
      <GitCheck />
      {data && !data.folders.length ? (
        <PartRows>
          <PartRow name="No project folders yet" says="Choose the folders your work is in.">
            {add}
          </PartRow>
        </PartRows>
      ) : (
        <>
          {data ? <FolderRows facts={data} busy={busy} coming={coming} onChoose={choose} /> : null}
          <PartActs>{add}</PartActs>
        </>
      )}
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
        (error: unknown) => {
          report(error);
          setProblem("Couldn’t check whether Git is on this computer. Commits may not be read.");
        },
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
