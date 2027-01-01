import { useRef } from "react";
import type { ExpenseRow } from "@/data/expenses";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { addReceipt } from "../../files/file-actions";
import { OpenFile } from "../../files/open-file";
import styles from "./expenses.module.css";
import { fitReceipt } from "./fit-receipt";

const ACCEPT = "image/*,application/pdf";

/** The receipt of an expense that is being added. */
export function ReceiptField({ onChoose }: { onChoose: (file: File | null) => void }) {
  return (
    <TextField
      label="Receipt, if you have one"
      type="file"
      accept={ACCEPT}
      hint="A picture or a PDF, up to 10 MB. You can add it later too."
      className={styles.file}
      onChange={(event) => onChoose(event.target.files?.[0] ?? null)}
    />
  );
}

/** The receipt in an expense's row: open it, add one, or put another in its place. An invoice doesn't lock it. */
export function ReceiptCell({ expense: { id, receipt, description } }: { expense: ExpenseRow }) {
  const input = useRef<HTMLInputElement>(null);
  const { run, busy, error } = useAction();
  return (
    <div className={styles.receipt}>
      {receipt ? <OpenFile id={receipt.id} name={receipt.name} says="Receipt" /> : null}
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
          const file = event.target.files?.[0];
          if (file) run(async () => addReceipt(id, await fitReceipt(file)));
          // So the same file can be chosen again after it was refused.
          event.target.value = "";
        }}
      />
      <Problem>{error}</Problem>
    </div>
  );
}
