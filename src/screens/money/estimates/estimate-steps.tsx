import { useState } from "react";
import type { EstimateSheet } from "@/data/estimate-sheet";
import { formatDate } from "@/domain/time";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Link } from "@/ui/link";
import { Problem } from "@/ui/notice";
import { go } from "@/ui/route";
import { useAction } from "@/ui/use-action";
import steps from "../invoice-steps.module.css";
import { AgreedForm, leavesAChoice, WhatWasAgreed } from "./agreed";
import { answer, copyToNewVersion, saveEstimatePdf, writeEstimateEmail } from "./estimate-actions";
import type { Shared } from "./estimate-screen";
import s from "./estimates.module.css";
import { DepositStep, ProjectStep } from "./yes-steps";

type Props = Shared & { sheet: EstimateSheet };

/** What is done with an estimate that has its number. After a yes, what the yes starts comes first. */
export function EstimateSteps(props: Props) {
  const { sheet, page } = props;
  const { agreed } = sheet;
  return (
    <>
      <ol className={steps.steps}>
        {agreed ? <ProjectStep sheet={sheet} agreed={agreed} /> : null}
        {agreed ? <DepositStep sheet={sheet} agreed={agreed} /> : null}
        <PdfStep {...props} />
        <EmailStep {...props} />
        <AnswerStep sheet={sheet} answeredOn={page.answeredOn} />
      </ol>
      <Versions sheet={sheet} />
    </>
  );
}

function PdfStep({ sheet: { id, number }, outcome, onOutcome }: Props) {
  const { run, busy, error } = useAction();
  const save = () => {
    onOutcome(null);
    run(
      () => saveEstimatePdf(id),
      (saved) => onOutcome({ id, saved }),
    );
  };
  return (
    <li>
      <h2>Save it as a PDF</h2>
      <p>It has number {number}. Saving it again gives you the same estimate.</p>
      <Button disabled={busy} onClick={save}>
        Save the PDF
      </Button>
      <p role="status">{typeof outcome?.saved === "string" ? `Saved to ${outcome.saved}` : null}</p>
      <Problem>{error ?? outcome?.problem}</Problem>
    </li>
  );
}

function EmailStep({ sheet, page: { clients, writtenOn } }: Props) {
  const [opened, setOpened] = useState(false);
  const { run, busy, error } = useAction();
  const email = clients.find((client) => client.id === sheet.clientId)?.email ?? "";
  const write = () =>
    run(
      () => writeEstimateEmail(sheet, email),
      () => setOpened(true),
    );
  return (
    <li>
      <h2>Email it</h2>
      <p>Your own email opens with the words written. You add the PDF and press send.</p>
      {email ? null : <p>{sheet.to.name} has no email address here, so fill in To yourself.</p>}
      <Button look={sheet.state === "waiting" && !writtenOn ? "main" : "second"} disabled={busy} onClick={write}>
        Write the email
      </Button>
      <p role="status">{opened ? "Add the PDF to it before you send it." : null}</p>
      {writtenOn ? <p>You last wrote it on {formatDate(writtenOn, "full")}.</p> : null}
      <Problem>{error}</Problem>
    </li>
  );
}

function AnswerStep({ sheet, answeredOn }: { sheet: EstimateSheet; answeredOn: string | null }) {
  const { run, busy, error } = useAction();
  const [asking, setAsking] = useState(false);
  const { id, state, project, deposit } = sheet;
  const say = (said: "accepted" | "declined" | null) => run(() => answer({ id, answer: said }));
  const marked = state === "accepted" ? "accepted" : "turned down";
  return (
    <li>
      <h2>When they answer</h2>
      {answeredOn ? (
        <>
          <p>
            You marked it {marked} on {formatDate(answeredOn, "full")}.
          </p>
          <WhatWasAgreed sheet={sheet} />
          {project || deposit ? null : (
            <Button look="text" disabled={busy} onClick={() => say(null)}>
              Take that back
            </Button>
          )}
        </>
      ) : (
        <>
          <p>Say so here. If it is a yes, you can make a project from it and ask for a deposit.</p>
          <div className={s.actions}>
            <Button disabled={busy} onClick={() => (leavesAChoice(sheet) ? setAsking(true) : say("accepted"))}>
              Mark accepted
            </Button>
            <Button disabled={busy} onClick={() => say("declined")}>
              Mark turned down
            </Button>
          </div>
        </>
      )}
      <Problem>{error}</Problem>
      <Dialog open={asking} onClose={() => setAsking(false)} title="What did they agree to?">
        <AgreedForm sheet={sheet} onDone={() => setAsking(false)} />
      </Dialog>
    </li>
  );
}

function Versions({ sheet: { id, versionOf, replacedBy } }: { sheet: EstimateSheet }) {
  const { run, busy, error } = useAction();
  const copy = () =>
    run(
      () => copyToNewVersion(id),
      (version) => go(`/money/estimates/${version}`),
    );
  return (
    <div className={s.versions}>
      {versionOf ? (
        <Link href={`/money/estimates/${versionOf.id}`} className={s.back}>
          It took the place of estimate {versionOf.number}
        </Link>
      ) : null}
      {replacedBy ? (
        <Link href={`/money/estimates/${replacedBy.id}`} className={s.back}>
          {replacedBy.number ? `Open the newer version, ${replacedBy.number}` : "Open the new version, a draft"}
        </Link>
      ) : (
        <Button look="text" disabled={busy} onClick={copy}>
          Make a new version
        </Button>
      )}
      <Problem>{error}</Problem>
    </div>
  );
}
