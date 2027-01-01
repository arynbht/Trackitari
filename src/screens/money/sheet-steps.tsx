import { useState, type ReactNode } from "react";
import type { Result } from "@/data/refusal";
import { formatDate } from "@/domain/time";
import { Button } from "@/ui/button";
import { Link } from "@/ui/link";
import { Empty, Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { useAction } from "@/ui/use-action";
import s from "./invoice-sheet.module.css";

type SaveProps = { save: () => Promise<Result<string>>; /** The main thing left to do. */ first?: boolean };

/** An invoice and a credit are both saved as a PDF this way. */
export function SavePdf({ save, first = false, children }: SaveProps & { children: ReactNode }) {
  const [savedTo, setSavedTo] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  return (
    <li>
      <h2>Save it as a PDF</h2>
      <p>{children}</p>
      <Button
        look={first ? "main" : "second"}
        disabled={busy}
        onClick={() => {
          setSavedTo(null);
          run(save, setSavedTo);
        }}
      >
        Save the PDF
      </Button>
      <p role="status">{savedTo ? `Saved to ${savedTo}` : null}</p>
      <Problem>{error}</Problem>
    </li>
  );
}

type EmailProps = {
  clientName: string;
  email: string;
  writtenOn: string | null;
  /** Null while there is no number for the email to name. */
  write: (() => Promise<Result<void>>) | null;
};

export function EmailStep({ clientName, email, writtenOn, write }: EmailProps) {
  const [opened, setOpened] = useState(false);
  const { run, busy, error } = useAction();
  return (
    <li>
      <h2>Email it</h2>
      <p>Your own email opens with the words written. You add the PDF and press send.</p>
      {write ? (
        <>
          {email ? null : <p>{clientName} has no email address here, so fill in To yourself.</p>}
          <Button disabled={busy} onClick={() => run(write, () => setOpened(true))}>
            Write the email
          </Button>
          <p role="status">{opened ? "Add the PDF to it before you send it." : null}</p>
          {writtenOn ? <p>You last wrote it on {formatDate(writtenOn, "full")}.</p> : null}
          <Problem>{error}</Problem>
        </>
      ) : (
        <p>Save the PDF first, so the email can name its number.</p>
      )}
    </li>
  );
}

export function NotThere({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main>
      <PageTop here="/money" title={title} />
      <div className={s.gone}>
        <Empty
          action={
            <Link href="/money" className={s.back}>
              Back to Money
            </Link>
          }
        >
          {children}
        </Empty>
      </div>
    </main>
  );
}
