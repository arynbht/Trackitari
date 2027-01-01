import { useState } from "react";
import type { Result } from "@/data/refusal";
import type { Sheet } from "@/domain/sheet";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import s from "./reports.module.css";
import { saveCsv, savePdf } from "./save";

/** What stands under a report: how it was counted, and its files. `of` tells two of them on a page apart. */
export function ReportFoot({ sheet, about = sheet.about, of }: { sheet: Sheet; about?: string[]; of?: string }) {
  const [savedTo, setSavedTo] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  const button = (label: string, work: (sheet: Sheet) => Promise<Result<string>>) => (
    <Button
      look="text"
      disabled={busy}
      aria-label={of ? `${label}: ${of}` : undefined}
      onClick={() => {
        setSavedTo(null);
        run(() => work(sheet), setSavedTo);
      }}
    >
      {label}
    </Button>
  );
  return (
    <div className={s.foot}>
      <p className={s.about}>{about.join(" ")}</p>
      <div className={s.files}>
        {button("Save as CSV", saveCsv)}
        {button("Save as PDF", savePdf)}
      </div>
      <p role="status" className={s.said}>
        {savedTo ? `Saved to ${savedTo}` : null}
      </p>
      <Problem>{error}</Problem>
    </div>
  );
}
