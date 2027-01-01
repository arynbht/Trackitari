import { useId, useState } from "react";
import type { InvoiceSheet } from "@/data/invoice-sheet";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { PartActs, PartForm, wide } from "@/ui/part";
import { go } from "@/ui/route";
import { useAction } from "@/ui/use-action";
import { typedAmount } from "../clients/project-dialog";
import { removeDraft, saveTerms } from "./draft-actions";
import s from "./invoice-sheet.module.css";

type Props = { sheet: InvoiceSheet; open: boolean; onClose: () => void };

export function TermsDialog({ sheet, open, onClose }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title="Days to pay, discount, tax and note">
      <TermsForm sheet={sheet} onDone={onClose} />
    </Dialog>
  );
}

function TermsForm({ sheet, onDone }: { sheet: InvoiceSheet; onDone: () => void }) {
  const [values, setValues] = useState({
    termsDays: String(sheet.termsDays),
    discountCents: typedAmount(sheet.discountCents || null),
    taxBasisPoints: sheet.taxBasisPoints ? String(sheet.taxBasisPoints / 100) : "",
    note: sheet.note,
  });
  const { run, busy, error } = useAction();
  const noteId = useId();
  const field = (name: keyof typeof values) => ({
    value: values[name],
    onChange: (event: { target: { value: string } }) => setValues({ ...values, [name]: event.target.value }),
  });
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(() => saveTerms({ id: sheet.id, ...values }), onDone);
      }}
    >
      <PartForm>
        <TextField label="Days to pay" inputMode="numeric" {...field("termsDays")} />
        <TextField label="Discount" inputMode="decimal" {...field("discountCents")} />
        <TextField label="Tax, percent" inputMode="decimal" {...field("taxBasisPoints")} />
        <div className={`${s.long} ${wide}`}>
          <label htmlFor={noteId}>Note</label>
          <textarea id={noteId} rows={3} maxLength={2000} {...field("note")} />
          <small>Printed on the invoice.</small>
        </div>
      </PartForm>
      <Problem>{error}</Problem>
      <PartActs>
        <Button type="submit" look="main" disabled={busy}>
          Save changes
        </Button>
      </PartActs>
    </form>
  );
}

/** Asks once more, then goes back to Money. */
export function DeleteDraftDialog({ sheet, open, onClose }: Props) {
  const { run, busy, error } = useAction();
  return (
    <Dialog open={open} onClose={onClose} title="Delete this draft?">
      <p>
        Its hours, expenses and fixed prices stay yours to bill. A repeating bill on it isn’t billed again for that
        time. Lines you added and words you changed are gone for good.
      </p>
      <Problem>{error}</Problem>
      <PartActs>
        <Button
          look="main"
          disabled={busy}
          onClick={() =>
            run(
              () => removeDraft(sheet.id),
              () => go("/money"),
            )
          }
        >
          Delete draft
        </Button>
        <Button onClick={onClose}>Keep it</Button>
      </PartActs>
    </Dialog>
  );
}
