"use client";

import { useState } from "react";
import { formatDate } from "@/domain/time";
import type { WaitingReceipt } from "@/server/receipts";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { deleteReceipt } from "./actions";
import { UseReceipt, type Choices } from "./expense-dialog";
import styles from "./expenses.module.css";

/** Receipts that came in by email and are on no expense yet. */
export function WaitingReceipts({ receipts, ...choices }: Choices & { receipts: WaitingReceipt[] }) {
  return (
    <section className={styles.waiting}>
      <h2>Receipts without an expense</h2>
      <ul>
        {receipts.map((receipt) => (
          <li key={receipt.id}>
            <span className={styles.what}>
              <a href={`/files/${receipt.id}`} download>
                {receipt.name}
              </a>
              <span>
                {receipt.from ? `From ${receipt.from}, ` : "Came in "}
                {formatDate(receipt.day)}
              </span>
            </span>
            <div className={styles.waitingActions}>
              <UseReceipt {...choices} receipt={receipt} />
              <DeleteReceipt receipt={receipt} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function DeleteReceipt({ receipt: { id, name } }: { receipt: WaitingReceipt }) {
  const [asking, setAsking] = useState(false);
  const { run, busy, error } = useAction();
  return (
    <>
      <Button
        look="text"
        disabled={busy}
        aria-label={asking ? `Delete ${name} for good` : `Delete ${name}`}
        onClick={() => (asking ? run(() => deleteReceipt(id)) : setAsking(true))}
      >
        {asking ? "Delete it for good" : "Delete"}
      </Button>
      <Problem>{error}</Problem>
    </>
  );
}
