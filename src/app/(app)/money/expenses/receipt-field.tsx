"use client";

import { useRef, useState } from "react";
import type { ExpenseRow } from "@/server/expenses";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { putReceipt } from "./actions";
import styles from "./expenses.module.css";
import { fitReceipt, TOO_LARGE } from "./fit-receipt";

const ACCEPT = "image/*,application/pdf";

/** The receipt of an expense that is being added. */
export function ReceiptField({ onChoose }: { onChoose: (file: File | null) => void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <TextField
      label="Receipt, if you have one"
      type="file"
      accept={ACCEPT}
      hint="A photo or a PDF. You can add it later too."
      error={error}
      className={styles.file}
      onChange={async (event) => {
        const { files } = event.target;
        const chosen = files?.[0];
        const file = chosen ? await fitReceipt(chosen) : null;
        setError(chosen && !file ? TOO_LARGE : null);
        onChoose(file);
      }}
    />
  );
}

/** The receipt in an expense's row: open it, add one, or put another in its place. An invoice doesn't lock it. */
export function ReceiptCell({ expense: { id, receipt, description } }: { expense: ExpenseRow }) {
  const input = useRef<HTMLInputElement>(null);
  const { run, busy, error, setError } = useAction();
  const add = async (chosen?: File) => {
    if (!chosen) return;
    const file = await fitReceipt(chosen);
    if (file) run(() => putReceipt({ expenseId: id, receipt: file }));
    else setError(TOO_LARGE);
  };
  return (
    <div className={styles.receipt}>
      {receipt ? (
        <a href={`/files/${receipt.id}`} download aria-label={`Download the receipt for ${description}`}>
          Receipt
        </a>
      ) : null}
      <Button
        look="text"
        disabled={busy}
        aria-label={`${receipt ? "Replace the" : "Add a"} receipt for ${description}`}
        onClick={() => input.current?.click()}
      >
        {busy ? "Adding" : receipt ? "Replace" : "Add receipt"}
      </Button>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        aria-label={`Receipt for ${description}`}
        onChange={(event) => {
          add(event.target.files?.[0]);
          // So the same file can be chosen again after it was refused.
          event.target.value = "";
        }}
      />
      <Problem>{error}</Problem>
    </div>
  );
}
