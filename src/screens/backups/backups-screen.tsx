import { useCallback, useEffect, useState } from "react";
import { messageFrom, report, type Result } from "@/data/refusal";
import { copyDay, dayBars, daysSince } from "@/domain/copies";
import { formatClock, formatDate, minuteOfDay } from "@/domain/time";
import type { Backup } from "@/native/native";
import { app, useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Empty, Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { Part, PartActs, PartRow, PartRows } from "@/ui/part";
import { Unread } from "@/ui/unread";
import { useAction } from "@/ui/use-action";
import {
  chooseSecondFolder,
  goBackTo,
  loadFacts,
  makeCopy,
  openCopies,
  stopSecondFolder,
  type Counts,
  type Facts,
} from "./backups-actions";
import s from "./backups.module.css";

const NEWEST_SHOWN = 4;
const LATE_AFTER_DAYS = 3;
const TALLEST_BAR = 52;

export function BackupsScreen() {
  const facts = useLoad(loadFacts);
  const { copies, problem, reread } = useBackups();
  if (!facts.data || !copies) return <Unread here="/settings" problem={facts.problem ?? problem} />;
  return (
    <main>
      <PageTop here="/settings" {...headline(copies, facts.data)}>
        <DaysPicture copies={copies} facts={facts.data} />
      </PageTop>
      <Problem>{problem}</Problem>
      <SecondPlace facts={facts.data} copies={copies} reread={reread} />
      <Copies copies={copies} facts={facts.data} reread={reread} />
    </main>
  );
}

/** The copies aren't in the data file, so they are read again after each thing done to them. */
function useBackups() {
  const [copies, setCopies] = useState<Backup[]>();
  const [problem, setProblem] = useState<string | null>(null);
  const reread = useCallback(
    () =>
      app()
        .backups()
        .then(
          (found) => {
            setCopies(found);
            setProblem(null);
          },
          (error: unknown) => setProblem(`Your copies couldn't be read. ${messageFrom(error) ?? "Try again."}`),
        ),
    [],
  );
  useEffect(() => {
    void reread();
  }, [reread]);
  return { copies, problem, reread };
}

/** Something done to the copies: what to say afterwards, or what went wrong. */
function useCopyWork(reread: () => Promise<void>) {
  const { run, busy, error } = useAction();
  const [said, setSaid] = useState<string | null>(null);
  const start = (work: () => Promise<Result<string | null>>, onDone: (said: string | null) => void = setSaid) => {
    setSaid(null);
    run(async () => {
      const result = await work();
      await reread();
      return result;
    }, onDone);
  };
  return { start, busy, error, said, setSaid };
}

const clockOf = (at: number, timezone: string) => formatClock(minuteOfDay(new Date(at), timezone), true);

const whenOf = (at: number, { today, timezone }: Facts) => `${copyDay(at, today, timezone)}, ${clockOf(at, timezone)}`;

const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function headline(copies: Backup[], facts: Facts) {
  const [newest] = copies;
  if (!newest) return { title: "There is no copy of your data yet." };
  const title = `Your last copy is from ${whenOf(newest.at, facts)}.`;
  const days = daysSince(newest.at, facts.today, facts.timezone);
  const here = copies.length === 1 ? "it is on this computer" : `all ${copies.length} are on this computer`;
  const alone = !facts.secondFolder;
  if (days < LATE_AFTER_DAYS) return { title, attention: alone ? `${capitalised(here)}.` : undefined };
  return { title, attention: `None made for ${days} days${alone ? `, and ${here} only` : ""}.` };
}

function DaysPicture({ copies, facts }: { copies: Backup[]; facts: Facts }) {
  const bars = dayBars(copies, facts.today, facts.timezone);
  const most = Math.max(1, ...bars.map(({ last }) => last?.entries ?? 0));
  return (
    <ol className={s.days} aria-label="The last 14 days">
      {bars.map(({ date, last }) => {
        const entries = last?.entries ?? null;
        const height = entries === null ? null : Math.max(2, Math.round((entries / most) * TALLEST_BAR));
        return (
          <li key={date}>
            {formatDate(date, "weekday")}
            <span className={s.unseen}>
              {entries === null ? ", no counted copy" : `, ${plural(entries, "entry", "entries")}`}
            </span>
            <i aria-hidden data-none={height === null || undefined} style={height === null ? undefined : { height }} />
          </li>
        );
      })}
    </ol>
  );
}

/** How old the newest copy in the second place is. Asked again when the copies here change. */
function NewestThere({ facts, copies }: { facts: Facts; copies: Backup[] }) {
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    app()
      .secondCopyAt()
      .then(
        (at) => (at === null ? "No copy from this computer is there yet." : newestThere(at, facts)),
        (error: unknown) => `It couldn’t be looked at. ${messageFrom(error) ?? ""}`,
      )
      .then((words) => current && setSaid(words), report);
    return () => {
      current = false;
    };
  }, [facts, copies]);
  return said;
}

function newestThere(at: number, facts: Facts): string {
  const days = daysSince(at, facts.today, facts.timezone);
  return `The newest copy there is from ${whenOf(at, facts)}${days >= LATE_AFTER_DAYS ? `, ${days} days ago` : ""}.`;
}

/** Said before a place is chosen, because it may be one other people can open. */
const NOT_LOCKED =
  "The copies aren’t locked: whoever can open that folder can read all of it, your bank details and calendar addresses too.";

type SecondProps = { facts: Facts; copies: Backup[]; reread: () => Promise<void> };

function SecondPlace({ facts, copies, reread }: SecondProps) {
  const folder = facts.secondFolder;
  const { start, busy, error, said } = useCopyWork(reread);
  const choose = () => start(chooseSecondFolder);
  return (
    <Part title="A second place" why="If this computer is lost or breaks, copies on it go too.">
      <PartRows>
        {folder ? (
          <PartRow
            name={<span className={s.path}>{folder}</span>}
            says={<NewestThere facts={facts} copies={copies} />}
            more={`Each day’s copy is saved there too, in the folder Trackitari. Each computer has its own folder in it. ${NOT_LOCKED}`}
          />
        ) : (
          <PartRow
            name="Not chosen yet"
            says="Pick a folder that is somewhere else: a USB drive, or one that OneDrive or Dropbox keeps."
            more={`Each day’s copy is saved there as well. ${NOT_LOCKED}`}
          >
            <Button look="main" disabled={busy} onClick={choose}>
              Choose a folder
            </Button>
          </PartRow>
        )}
      </PartRows>
      {folder ? (
        <PartActs>
          <Button disabled={busy} onClick={choose}>
            Choose another folder
          </Button>
          <Button look="text" disabled={busy} onClick={() => start(stopSecondFolder)}>
            Stop copying there
          </Button>
        </PartActs>
      ) : null}
      <Outcome said={said} error={error} />
    </Part>
  );
}

function Outcome({ said, error }: { said: string | null; error: string | null }) {
  return (
    <div className={s.outcome}>
      {said ? <p role="status">{said}</p> : null}
      <Problem>{error}</Problem>
    </div>
  );
}

function Copies({ copies, facts, reread }: { copies: Backup[]; facts: Facts; reread: () => Promise<void> }) {
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState<Backup | null>(null);
  const { start, busy, error, said, setSaid } = useCopyWork(reread);
  const ask = (copy: Backup) => {
    setSaid(null);
    setAsking(copy);
  };
  return (
    <Part title="Copies" why="One a day and one before every update. The last 30 are kept.">
      {copies.length ? (
        <PartRows>
          {(all ? copies : copies.slice(0, NEWEST_SHOWN)).map((copy) => (
            <CopyRow key={copy.name} copy={copy} facts={facts} onGoBack={ask} />
          ))}
        </PartRows>
      ) : (
        <Empty>No copies yet.</Empty>
      )}
      <PartActs>
        <Button disabled={busy} onClick={() => start(makeCopy)}>
          Make a copy now
        </Button>
        {!all && copies.length > NEWEST_SHOWN ? (
          <Button look="text" onClick={() => setAll(true)}>
            Show all {copies.length}
          </Button>
        ) : null}
        <Button look="text" onClick={() => start(openCopies)}>
          Open the folder
        </Button>
      </PartActs>
      <Outcome said={said} error={error} />
      {asking ? (
        <GoBack
          copy={asking}
          facts={facts}
          reread={reread}
          onClose={() => setAsking(null)}
          onBack={(words) => {
            setAsking(null);
            setSaid(words);
          }}
        />
      ) : null}
    </Part>
  );
}

const REASONS: Record<Backup["why"], string> = {
  day: "",
  update: ", made before an update",
  restore: ", made before going back to an older copy",
  asked: ", made when you asked",
};

/** What a copy holds, or null when it couldn't be opened to count. */
const countsIn = ({ entries, clients }: Backup): Counts | null =>
  entries === null || clients === null ? null : { entries, clients };

function CopyRow({ copy, facts, onGoBack }: { copy: Backup; facts: Facts; onGoBack: (copy: Backup) => void }) {
  const holds = countsIn(copy);
  return (
    <PartRow
      name={capitalised(whenOf(copy.at, facts))}
      says={
        holds
          ? `${plural(holds.entries, "entry", "entries")}, ${plural(holds.clients, "client", "clients")}${REASONS[copy.why]}`
          : "This copy couldn't be opened to count what is in it."
      }
    >
      {holds ? <Button onClick={() => onGoBack(copy)}>Go back to this</Button> : null}
    </PartRow>
  );
}

type GoBackProps = {
  copy: Backup;
  facts: Facts;
  reread: () => Promise<void>;
  onClose: () => void;
  onBack: (said: string | null) => void;
};

function GoBack({ copy, facts, reread, onClose, onBack }: GoBackProps) {
  const { start, busy, error } = useCopyWork(reread);
  const holds = countsIn(copy);
  const when = whenOf(copy.at, facts);
  return (
    <Dialog open onClose={onClose} title={`Go back to ${when}?`}>
      <p className={s.question}>
        {holds ? difference(facts.here, holds) : null} Trackitari first copies what you have now, so you can come back
        to it.
      </p>
      <PartActs>
        <Button look="main" disabled={busy} onClick={() => start(() => goBackTo(copy.name, when), onBack)}>
          Go back to {copyDay(copy.at, facts.today, facts.timezone)}
        </Button>
        <Button onClick={onClose}>Keep what I have</Button>
      </PartActs>
      <Outcome said={null} error={error} />
    </Dialog>
  );
}

const one = (count: number, single: string, many: string) => (count === 1 ? `one ${single}` : `${count} ${many}`);

/** "31 entries and one client", leaving out what there is none of. */
const listed = (entries: number, clients: number) =>
  [entries > 0 && one(entries, "entry", "entries"), clients > 0 && one(clients, "client", "clients")]
    .filter(Boolean)
    .join(" and ");

function difference(here: Counts, then: Counts): string {
  const gone = listed(here.entries - then.entries, here.clients - then.clients);
  const back = listed(then.entries - here.entries, then.clients - here.clients);
  const said = [
    gone && `${capitalised(gone)} added since then will be gone from your pages.`,
    back && `${capitalised(back)} removed since then will come back to your pages.`,
  ].filter(Boolean);
  return said.join(" ") || "You have as many entries and clients now as then. Changes made since then will be undone.";
}
