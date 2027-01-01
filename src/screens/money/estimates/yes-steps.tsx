/** What a yes starts: the project, and a deposit. */
import { useState } from "react";
import type { BilledLine } from "@/data/deposits";
import type { EstimateSheet } from "@/data/estimate-sheet";
import type { Bills } from "@/data/estimate-start";
import { formatMoney } from "@/domain/money";
import { formatMinutes } from "@/domain/time";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Link } from "@/ui/link";
import { Problem } from "@/ui/notice";
import { PartActs, PartForm, wide } from "@/ui/part";
import { go } from "@/ui/route";
import { useAction } from "@/ui/use-action";
import { typedAmount } from "../../clients/project-dialog";
import { makeProject, putDepositOn, takeDepositOffDraft } from "./estimate-actions";
import s from "./estimates.module.css";

const toInvoice = (id: string) => go(`/money/${id}`);

export function ProjectStep({ sheet }: { sheet: EstimateSheet }) {
  const [asking, setAsking] = useState(false);
  const { project } = sheet;
  return (
    <li>
      <h2>Start the work</h2>
      {project ? (
        <Link href={`/projects/${project.id}`} className={s.back}>
          Open the project {project.name}
        </Link>
      ) : (
        <>
          <p>Make a project from it, so your time has somewhere to go.</p>
          <Button look="main" onClick={() => setAsking(true)}>
            Make a project
          </Button>
        </>
      )}
      <Dialog open={asking} onClose={() => setAsking(false)} title="Make a project">
        <ProjectForm sheet={sheet} />
      </Dialog>
    </li>
  );
}

/** What the choice means for this estimate, in numbers. */
function meaning(bills: Bills, { lines, totalMinutes, totalCents, currency }: EstimateSheet): string {
  if (bills === "price") {
    return `Its fixed price is ${formatMoney(totalCents, currency)}. You bill that once, whatever time it takes.`;
  }
  const budget = `Its budget is ${formatMinutes(totalMinutes)} hours.`;
  const fixed = lines.reduce((sum, line) => sum + (line.minutes === null ? line.amountCents : 0), 0);
  if (!fixed) return budget;
  return `${budget} The ${formatMoney(fixed, currency)} that isn’t hours has to go on an invoice by hand.`;
}

function ProjectForm({ sheet }: { sheet: EstimateSheet }) {
  const { id } = sheet;
  const [name, setName] = useState(sheet.title);
  const [bills, setBills] = useState<Bills>("price");
  const { run, busy, error } = useAction();
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(
          () => makeProject({ id, name, bills }),
          (made) => go(`/projects/${made}`),
        );
      }}
    >
      <PartForm>
        <TextField label="Name" maxLength={160} value={name} onChange={(event) => setName(event.target.value)} />
        {sheet.totalMinutes ? (
          <SelectField
            label="You bill"
            value={bills}
            onChange={(event) => setBills(event.target.value === "hours" ? "hours" : "price")}
          >
            <option value="price">The price agreed</option>
            <option value="hours">The hours it takes</option>
          </SelectField>
        ) : null}
        <p className={wide}>{meaning(bills, sheet)}</p>
      </PartForm>
      <Problem>{error}</Problem>
      <PartActs>
        <Button type="submit" look="main" disabled={busy}>
          Make the project
        </Button>
      </PartActs>
    </form>
  );
}

const onWhich = ({ printedNumber }: BilledLine) =>
  printedNumber ? `on invoice ${printedNumber}` : "on a draft invoice";

export function DepositStep({ sheet }: { sheet: EstimateSheet }) {
  const [asking, setAsking] = useState(false);
  const { deposit, currency } = sheet;
  return (
    <li>
      <h2>Ask for a deposit</h2>
      {deposit ? (
        <>
          <Link href={`/money/${deposit.invoiceId}`} className={s.back}>
            {formatMoney(deposit.cents, currency)} is {onWhich(deposit)}
          </Link>
          <DepositOff sheet={sheet} />
        </>
      ) : (
        <>
          <p>Part of the price, billed before you start.</p>
          <Button onClick={() => setAsking(true)}>Bill a deposit</Button>
        </>
      )}
      <Dialog open={asking} onClose={() => setAsking(false)} title="Bill a deposit">
        <DepositForm sheet={sheet} />
      </Dialog>
    </li>
  );
}

function DepositForm({ sheet: { id, totalCents, to } }: { sheet: EstimateSheet }) {
  const [amount, setAmount] = useState(typedAmount(Math.round(totalCents / 2)));
  const { run, busy, error } = useAction();
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(() => putDepositOn({ id, amount }), toInvoice);
      }}
    >
      <TextField
        label="Amount"
        inputMode="decimal"
        value={amount}
        hint={`It goes on a draft invoice to ${to.name}, for you to look at first.`}
        onChange={(event) => setAmount(event.target.value)}
      />
      <Problem>{error}</Problem>
      <PartActs>
        <Button type="submit" look="main" disabled={busy}>
          Put it on a draft
        </Button>
      </PartActs>
    </form>
  );
}

/** Once the deposit is billed, the last invoice has to leave it out. */
function DepositOff({ sheet: { id, deposit, depositOff } }: { sheet: EstimateSheet }) {
  const { run, busy, error } = useAction();
  if (!deposit?.printedNumber || deposit.credited === "all") return null;
  if (depositOff) {
    return (
      <Link href={`/money/${depositOff.invoiceId}`} className={s.back}>
        It is taken off {onWhich(depositOff)}
      </Link>
    );
  }
  return (
    <>
      <p>It comes off by itself when you bill the price of its project. If you bill anything else, take it off here.</p>
      <Button disabled={busy} onClick={() => run(() => takeDepositOffDraft(id), toInvoice)}>
        Take it off the next invoice
      </Button>
      <Problem>{error}</Problem>
    </>
  );
}
