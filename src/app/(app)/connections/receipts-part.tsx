"use client";

import Link from "next/link";
import { Button } from "@/ui/button";
import { CopyLink } from "@/ui/copy-link";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { changeReceiptAddress } from "./receipts-actions";
import styles from "./connections.module.css";

type Props = {
  address: string | null;
  setUp: boolean;
  /** Receipts of theirs that are on no expense yet. */
  waiting: number;
  canManage: boolean;
};

/** The address a person forwards receipts to. */
export function ReceiptsPart({ address, setUp, waiting, canManage }: Props) {
  const { run, busy, error } = useAction();
  const change = () => run(() => changeReceiptAddress(null));
  return (
    <section className={styles.part}>
      <div>
        <h2>Receipts by email</h2>
        <p className={styles.found}>{waiting ? `${waiting} without an expense` : "None waiting"}</p>
      </div>
      <div className={styles.body}>
        <p>
          Forward a receipt to an address of your own. Its photos and PDFs wait under Expenses
          {canManage
            ? " for you to add the amount and the client."
            : ", where an owner or a manager adds the rest."}{" "}
          Nothing else in the email is kept.
        </p>
        {!setUp ? (
          <p className={styles.todo}>
            This is off, because receiving email isn&apos;t set up for this copy of Trackitari yet.
          </p>
        ) : address ? (
          <>
            <div className={styles.form}>
              <CopyLink url={address} label="Your address for receipts" />
            </div>
            <p>Anyone who has it can send you receipts. A new address stops this one at once.</p>
            <Button look="text" disabled={busy} onClick={change}>
              Get a new address
            </Button>
          </>
        ) : (
          <Button look="main" disabled={busy} onClick={change}>
            Get an address
          </Button>
        )}
        <Problem>{error}</Problem>
        {waiting && canManage ? <Link href="/money/expenses">See what is waiting</Link> : null}
      </div>
    </section>
  );
}
