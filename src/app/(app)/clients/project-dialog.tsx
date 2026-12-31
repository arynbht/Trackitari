"use client";

import { useState } from "react";
import type { ProjectSummary } from "@/server/projects";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { saveProject } from "../projects/actions";
import styles from "./_parts/parts.module.css";

export type ClientChoice = { id: string; name: string };

type Props = {
  open: boolean;
  onClose: () => void;
  /** Whose it is, or the clients to choose from. */
  client: string | ClientChoice[];
  project?: ProjectSummary;
  /** With the new project's id. Without it the window only closes. */
  onAdded?: (id: string) => void;
};

/** Adds a project, or changes `project` when one is given. */
export function ProjectDialog({ open, onClose, ...props }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title={props.project ? "Change this project" : "Add a project"}>
      <ProjectForm onDone={onClose} {...props} />
    </Dialog>
  );
}

type Bills = "hour" | "price" | "free";
type BudgetIn = "none" | "hours" | "money";

export const typedAmount = (cents: number | null) =>
  cents === null ? "" : cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100);

type Settings = Omit<ProjectSummary, "id" | "minutes" | "unbilledCents" | "repos" | "archived">;

/** A project nothing has been agreed for yet. */
const NEW: Settings = {
  name: "",
  code: "",
  startsOn: null,
  billable: true,
  rateCents: null,
  fixedCents: null,
  budgetMinutes: null,
  budgetCents: null,
  budgetEvery: "once",
};

function fieldsOf({ name, code, startsOn, budgetEvery, ...from }: Settings) {
  const bills: Bills = from.fixedCents ? "price" : from.billable ? "hour" : "free";
  const budgetIn: BudgetIn = from.budgetMinutes ? "hours" : from.budgetCents ? "money" : "none";
  return {
    name,
    code,
    startsOn: startsOn ?? "",
    bills,
    rate: typedAmount(from.rateCents),
    price: typedAmount(from.fixedCents),
    priceCoversLogged: true,
    budgetIn,
    budgetHours: from.budgetMinutes ? String(Math.round((from.budgetMinutes / 60) * 100) / 100) : "",
    budgetAmount: typedAmount(from.budgetCents),
    budgetEvery,
  };
}

type Fields = ReturnType<typeof fieldsOf>;

/** Only what is on the page is sent, so a budget that was typed and then turned off is not kept. */
function toSend({ bills, budgetIn, ...fields }: Fields, project?: ProjectSummary) {
  const priced = bills === "price";
  return {
    id: project?.id ?? null,
    name: fields.name,
    code: fields.code,
    startsOn: fields.startsOn,
    billable: bills === "hour",
    rate: bills === "hour" ? fields.rate : typedAmount(project?.rateCents ?? null),
    price: priced ? fields.price : "",
    priceCoversLogged: priced && !project?.fixedCents && fields.priceCoversLogged,
    budgetHours: !priced && budgetIn === "hours" ? fields.budgetHours : "",
    budgetAmount: !priced && budgetIn === "money" ? fields.budgetAmount : "",
    budgetEvery: priced ? ("once" as const) : fields.budgetEvery,
  };
}

/** What a choice needs typed, when nothing was. */
function missing({ bills, price, budgetIn, budgetHours, budgetAmount }: Fields): string | null {
  if (bills === "price") return price.trim() ? null : "Enter the price you agreed.";
  if (budgetIn === "hours" && !budgetHours.trim()) return "Enter how many hours the budget is, or choose no budget.";
  if (budgetIn === "money" && !budgetAmount.trim()) return "Enter how much the budget is, or choose no budget.";
  return null;
}

function ProjectForm({ client, project, onDone, onAdded }: Omit<Props, "open" | "onClose"> & { onDone: () => void }) {
  const [fields, setFields] = useState(() => fieldsOf(project ?? NEW));
  const [clientId, setClientId] = useState(typeof client === "string" ? client : "");
  const { run, busy, error, setError } = useAction();
  const set = (change: Partial<Fields>) => setFields({ ...fields, ...change });
  const field = (name: "name" | "code" | "startsOn") => ({
    value: fields[name],
    onChange: (event: { target: { value: string } }) => set({ [name]: event.target.value }),
  });

  const save = () => {
    const problem = missing(fields);
    if (problem) return setError(problem);
    run(
      () => saveProject({ clientId, ...toSend(fields, project) }),
      (id) => (project || !onAdded ? onDone() : onAdded(id)),
    );
  };

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {typeof client === "string" ? null : <ClientField clients={client} value={clientId} onChange={setClientId} />}
      <TextField label="Name" required maxLength={160} {...field("name")} />
      <div className={styles.pair}>
        <TextField label="Code" maxLength={20} hint="Short, such as HAR-2." {...field("code")} />
        <TextField label="Starts" type="date" {...field("startsOn")} />
      </div>
      <Billing fields={fields} set={set} project={project} />
      {fields.bills === "price" ? null : <BudgetFields fields={fields} set={set} />}
      {project ? (
        <p className={styles.aside}>Time already logged keeps its rate, and stays billable or not as it was.</p>
      ) : null}
      <Problem>{error}</Problem>
      <div>
        <Button look="main" type="submit" disabled={busy}>
          {project ? "Save project" : "Add project"}
        </Button>
      </div>
    </form>
  );
}

type ClientFieldProps = { clients: ClientChoice[]; value: string; onChange: (id: string) => void };

export function ClientField({ clients, value, onChange }: ClientFieldProps) {
  return (
    <SelectField label="Client" required value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="" disabled>
        Choose one
      </option>
      {clients.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </SelectField>
  );
}

type PartProps = { fields: Fields; set: (change: Partial<Fields>) => void };

function Billing({ fields, set, project }: PartProps & { project?: ProjectSummary }) {
  const turnsFixed = fields.bills === "price" && project && !project.fixedCents && project.unbilledCents;
  return (
    <>
      <div className={styles.pair}>
        <SelectField
          label="How it bills"
          value={fields.bills}
          onChange={(event) => set({ bills: event.target.value as Bills })}
        >
          <option value="hour">By the hour</option>
          <option value="price">A fixed price</option>
          <option value="free">Not billed</option>
        </SelectField>
        {fields.bills === "hour" ? (
          <TextField
            label="Hourly rate"
            inputMode="decimal"
            hint="Leave it empty to use the client's."
            value={fields.rate}
            onChange={(event) => set({ rate: event.target.value })}
          />
        ) : null}
        {fields.bills === "price" ? (
          <TextField
            label="Price"
            required
            inputMode="decimal"
            hint="Its hours are not billed."
            value={fields.price}
            onChange={(event) => set({ price: event.target.value })}
          />
        ) : null}
      </div>
      {turnsFixed ? (
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={fields.priceCoversLogged}
            onChange={(event) => set({ priceCoversLogged: event.target.checked })}
          />
          The price covers the time that isn&apos;t billed yet
        </label>
      ) : null}
    </>
  );
}

function BudgetFields({ fields, set }: PartProps) {
  const { budgetIn, budgetEvery } = fields;
  return (
    <>
      <div className={styles.pair}>
        <SelectField
          label="Budget"
          value={budgetIn}
          onChange={(event) => set({ budgetIn: event.target.value as BudgetIn })}
        >
          <option value="none">No budget</option>
          <option value="hours">In hours</option>
          <option value="money">In money</option>
        </SelectField>
        {budgetIn === "none" ? null : (
          <SelectField
            label="It lasts for"
            value={budgetEvery}
            onChange={(event) => set({ budgetEvery: event.target.value as Fields["budgetEvery"] })}
          >
            <option value="once">The whole project</option>
            <option value="month">One month, then starts again</option>
          </SelectField>
        )}
      </div>
      {budgetIn === "hours" ? (
        <TextField
          label="Budget in hours"
          inputMode="decimal"
          value={fields.budgetHours}
          onChange={(event) => set({ budgetHours: event.target.value })}
        />
      ) : null}
      {budgetIn === "money" ? (
        <TextField
          label="Budget in money"
          inputMode="decimal"
          hint="Billable time and the costs you pass on count against it."
          value={fields.budgetAmount}
          onChange={(event) => set({ budgetAmount: event.target.value })}
        />
      ) : null}
    </>
  );
}
