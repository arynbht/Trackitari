import { useState } from "react";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { PartActs } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { openKept, saveCopy, type Opened } from "./file-actions";
import styles from "./files.module.css";

type Props = { id: string; name: string; /** What the button says, when that isn't the file's name. */ says?: string };

/** The whole path is too long for a row. Its folder and name are enough to find it. */
function whereSaved(path: string): string {
  const [name, folder] = path.split(/[\\/]/).reverse();
  return folder ? `Saved in ${folder} as ${name}` : `Saved as ${name}`;
}

/** Opens a kept file: a picture in the window, and anything else as a copy in Downloads. */
export function OpenFile({ id, name, says = name }: Props) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const { run, busy, error } = useAction();
  const picture = opened && "picture" in opened ? opened : null;
  // The window also closes when a copy was saved, and where it went has to stay.
  const closePicture = () => setOpened((now) => (now && "picture" in now ? null : now));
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
          <span title={opened.savedTo}>{whereSaved(opened.savedTo)}</span>
        </small>
      ) : null}
      <Problem>{error}</Problem>
      <Dialog open={picture !== null} onClose={closePicture} title={name}>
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
