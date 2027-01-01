import { useState } from "react";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { PartActs } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { openKept, saveCopy, type Opened } from "./file-actions";
import styles from "./files.module.css";

type Props = { id: string; name: string; /** What the button says, when that isn't the file's name. */ says?: string };

/** Opens a kept file: a picture in the window, and anything else as a copy in Downloads. */
export function OpenFile({ id, name, says = name }: Props) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const { run, busy, error } = useAction();
  const picture = opened && "picture" in opened ? opened : null;
  return (
    <>
      <Button
        look="text"
        className={styles.open}
        aria-label={`Open ${name}`}
        disabled={busy}
        onClick={() => run(() => openKept(id), setOpened)}
      >
        {says}
      </Button>
      {opened && "savedTo" in opened ? (
        <small role="status" className={styles.saved}>
          Saved to {opened.savedTo}
        </small>
      ) : null}
      <Problem>{error}</Problem>
      <Dialog open={picture !== null} onClose={() => setOpened(null)} title={name}>
        {picture ? (
          <>
            <img src={picture.picture} alt={name} className={styles.picture} />
            <PartActs>
              <Button disabled={busy} onClick={() => run(() => saveCopy(picture.file), setOpened)}>
                Save a copy
              </Button>
            </PartActs>
          </>
        ) : null}
      </Dialog>
    </>
  );
}
