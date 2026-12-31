"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/ui/button";
import { CopyLink } from "@/ui/copy-link";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { deleteDraft, linkAgain } from "./actions";
import styles from "./estimates.module.css";

/** The link of an estimate that was sent. The first one can't be read again, so this is a new one. */
export function LinkAgain({ id, clientName }: { id: string; clientName: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  return (
    <div className={styles.again}>
      <Button disabled={busy} onClick={() => run(() => linkAgain(id), setUrl)}>
        Get the link again
      </Button>
      <Problem>{error}</Problem>
      <Dialog open={url !== null} onClose={() => setUrl(null)} title={`A link for ${clientName}`}>
        <div className={styles.confirm}>
          <p>This is a new link to the same page. One you sent before keeps working until it is a year old.</p>
          <CopyLink url={url ?? ""} />
        </div>
      </Dialog>
    </div>
  );
}

export function DeleteDraft({ id, title }: { id: string; title: string }) {
  const [asking, setAsking] = useState(false);
  const router = useRouter();
  const { run, busy, error } = useAction();
  const remove = () =>
    run(
      () => deleteDraft(id),
      () => router.replace("/money/estimates" as Route),
    );
  return (
    <>
      <Button look="text" onClick={() => setAsking(true)}>
        Delete draft
      </Button>
      <Dialog open={asking} onClose={() => setAsking(false)} title={`Delete ${title || "this draft"}?`}>
        <div className={styles.confirm}>
          <p>It was never sent, so nobody else has seen it. This can&apos;t be undone.</p>
          <Problem>{error}</Problem>
          <div className={styles.actions}>
            <Button look="main" disabled={busy} onClick={remove}>
              Delete it
            </Button>
            <Button look="text" disabled={busy} onClick={() => setAsking(false)}>
              Keep it
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
