import type { FolderRow } from "@/data/tools";
import { copyDay } from "@/domain/copies";
import { formatClock, instantAt } from "@/domain/time";
import { SelectField } from "@/ui/field";
import { PartRow, PartRows } from "@/ui/part";
import {
  choiceOf,
  COMING,
  NOT_FOR_A_CLIENT,
  STOP_READING,
  type Choice,
  type ComingClient,
  type loadTools,
} from "./folder-actions";
import s from "./tools.module.css";

type Facts = Awaited<ReturnType<typeof loadTools>>;

type Props = { facts: Facts; busy: boolean; coming?: ComingClient; onChoose: (id: string, choice: string) => void };

export function FolderRows({ facts, busy, coming, onChoose }: Props) {
  return (
    <PartRows>
      {facts.folders.map((folder) => {
        const chosen = coming?.folderIds.includes(folder.id) ? COMING : choiceOf(folder);
        return (
          <PartRow
            key={folder.id}
            name={folder.name}
            says={<FolderSays folder={folder} facts={facts} />}
            more={folder.path}
          >
            <SelectField
              label={`Client for ${folder.name}`}
              className={chosen ? s.pick : `${s.pick} ${s.unchosen}`}
              value={chosen}
              disabled={busy}
              onChange={(event) => onChoose(folder.id, event.target.value)}
            >
              {chosen ? null : (
                <option value="" disabled>
                  Choose a client
                </option>
              )}
              {coming ? <option value={COMING}>{coming.name}</option> : null}
              {choicesFor(folder, facts).map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
              <option value={NOT_FOR_A_CLIENT}>Not for a client</option>
              <option value={STOP_READING}>Stop reading this folder</option>
            </SelectField>
          </PartRow>
        );
      })}
    </PartRows>
  );
}

/** A folder whose project is finished or archived still has to show whose it is. */
function choicesFor(folder: FolderRow, { choices, clients }: Facts): Choice[] {
  const chosen = choiceOf(folder);
  const owner = clients.find(({ id }) => id === folder.clientId);
  if (!owner || folder.notForAClient || choices.some(({ value }) => value === chosen)) return choices;
  return [{ value: chosen, label: `${owner.name}, a finished project` }, ...choices];
}

function FolderSays({ folder, facts }: { folder: FolderRow; facts: Facts }) {
  const { lastCommit, problem, waiting } = folder;
  return (
    <>
      <span className={s.line}>
        {lastCommit ? `Last commit ${whenOf(lastCommit, facts)}` : "No commits of yours seen yet"}
      </span>
      {problem ? <span className={`${s.line} ${s.problem}`}>{problem}</span> : null}
      {waiting ? (
        <strong className={`${s.line} ${s.waiting}`}>
          {waiting === 1 ? "1 commit is" : `${waiting} commits are`} waiting for a client
        </strong>
      ) : null}
    </>
  );
}

/** Such as "today at 12:18" or "Sunday at 5:30". */
function whenOf({ date, minute }: NonNullable<FolderRow["lastCommit"]>, { today, timezone }: Facts): string {
  const day = copyDay(instantAt(date, minute, timezone).getTime(), today, timezone);
  const said = day === "Today" || day === "Yesterday" ? day.toLowerCase() : day;
  return `${said} at ${formatClock(minute)}`;
}
