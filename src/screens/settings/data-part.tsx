import { useEffect, useState } from "react";
import { report } from "@/data/refusal";
import { app } from "@/ui/app";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { Part, PartActs, PartRow, PartRows } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { eraseEverything, lookForCopies, saveEverything, startAgain, type SecondPlace } from "./data-actions";
import styles from "./settings.module.css";

/** The way out: everything in one file, or everything gone. */
export function DataPart() {
  const { run, busy, error } = useAction();
  const [saved, setSaved] = useState<string | null>(null);
  const [erasing, setErasing] = useState(false);
  const [left, setLeft] = useState<string | null>(null);
  const save = () => {
    setSaved(null);
    run(saveEverything, setSaved);
  };
  return (
    <Part title="Your data" why="It is yours, to take with you or to remove.">
      <PartRows>
        <PartRow
          name="Take your data out"
          says="One zip in Downloads, with a file for a spreadsheet for each kind of thing, and your receipts and files."
          more="What your tools saw and the addresses of your calendars aren’t in it."
        >
          <Button disabled={busy} onClick={save}>
            {busy ? "Saving" : "Save the zip"}
          </Button>
        </PartRow>
        <PartRow name="Erase everything" says="Removes it all from this computer, with every copy made here.">
          <Button onClick={() => setErasing(true)}>Erase everything</Button>
        </PartRow>
      </PartRows>
      <p role="status" className={styles.said}>
        {saved ? `Saved as ${saved}` : ""}
      </p>
      <Problem>{error}</Problem>
      <Dialog
        open={erasing}
        onClose={() => (left ? startAgain() : setErasing(false))}
        title={left ? "Not all of it is gone" : "Erase everything?"}
      >
        {left ? <Leftover said={left} /> : <Erase onLeft={setLeft} />}
      </Dialog>
    </Part>
  );
}

function Erase({ onLeft }: { onLeft: (said: string) => void }) {
  const [typed, setTyped] = useState("");
  const [second, setSecond] = useState<SecondPlace | null>(null);
  const [secondToo, setSecondToo] = useState(false);
  const { run, busy, error } = useAction();
  useEffect(() => void lookForCopies().then(setSecond, report), []);
  const sure = typed.trim().toLowerCase() === "erase";
  return (
    <form
      className={styles.erase}
      onSubmit={(event) => {
        event.preventDefault();
        if (!sure) return;
        run(
          () => eraseEverything(secondToo),
          (said) => (said ? onLeft(said) : startAgain()),
        );
      }}
    >
      <p>
        Your clients, time, invoices, files and settings are removed from this computer, and so is every copy Trackitari
        made here. You can’t get them back. You may need your invoices for your taxes, so save their PDFs and take your
        data out first.
      </p>
      <p>
        It can’t remove what you saved or sent: PDFs and zips in Downloads, and emails.
        {second ? "" : " If you chose a second place for copies before, delete the folder Trackitari there yourself."}
      </p>
      {second?.copies === "unreached" ? (
        <p>
          Your second place, {second.folder}, can’t be reached now, so the copies there stay. Delete the folder
          Trackitari there yourself.
        </p>
      ) : null}
      {second?.copies === "some" ? (
        <label>
          <input type="checkbox" checked={secondToo} onChange={(event) => setSecondToo(event.target.checked)} />
          <span>Remove this computer’s copies in {second.folder} too</span>
        </label>
      ) : null}
      <TextField
        label="Type “erase” to confirm"
        autoComplete="off"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      <Problem>{error}</Problem>
      <PartActs>
        <Button type="submit" look="main" disabled={!sure || busy}>
          {busy ? "Erasing" : "Erase everything"}
        </Button>
      </PartActs>
    </form>
  );
}

/** The data is gone, but not all of its copies. It is said before the first page takes its place. */
function Leftover({ said }: { said: string }) {
  const { run, busy, error } = useAction();
  const open = async () => {
    await app().openBackups();
    return { ok: true as const, data: undefined };
  };
  return (
    <div className={styles.erase}>
      <p role="alert">Your data is erased. {said}</p>
      <Problem>{error}</Problem>
      <PartActs>
        <Button look="main" onClick={startAgain}>
          Go to the first page
        </Button>
        <Button disabled={busy} onClick={() => run(open)}>
          Open the folder
        </Button>
      </PartActs>
    </div>
  );
}
