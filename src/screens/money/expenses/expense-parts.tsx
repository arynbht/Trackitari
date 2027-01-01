import { useId } from "react";
import type { DistanceUnit } from "@/domain/drive";
import { CATEGORIES, CATEGORY_KEYS, chargeOf, parsePercent, type Category } from "@/domain/expense";
import { formatMoney } from "@/domain/money";
import { Button } from "@/ui/button";
import { SelectField, TextField } from "@/ui/field";
import parts from "../../clients/parts.module.css";
import { categoryOf, type Fields, type Terms, type Who } from "./expense-fields";
import styles from "./expenses.module.css";

type PartProps = { fields: Fields; set: (change: Partial<Fields>) => void };

export function CostField({ unit, fields, set }: PartProps & { unit: DistanceUnit }) {
  const name = fields.isDrive ? "distance" : "amount";
  return (
    <TextField
      label={!fields.isDrive ? "Amount" : unit === "mi" ? "Miles" : "Kilometers"}
      required
      inputMode="decimal"
      value={fields[name]}
      onChange={(event) => set({ [name]: event.target.value })}
    />
  );
}

/** Turns what was spent into a drive and back, and says what the drive comes to. */
export function AsADrive({ terms, says, fields, set }: PartProps & { terms: Terms; says: string | null }) {
  const { isDrive } = fields;
  return (
    <>
      {isDrive && terms.asked ? <RateFields fields={fields} set={set} /> : null}
      <div className={styles.switchCost}>
        {isDrive && says ? <span>{says}</span> : null}
        <Button look="text" onClick={() => set({ isDrive: !isDrive })}>
          {isDrive ? "Enter an amount instead" : "It was a drive"}
        </Button>
      </div>
    </>
  );
}

/** Only asked for until it is set. */
function RateFields({ fields, set }: PartProps) {
  return (
    <div className={parts.pair}>
      <TextField
        label="What each one comes to"
        required
        inputMode="decimal"
        placeholder="0.70"
        hint="Kept in Settings for your next drives."
        value={fields.rate}
        onChange={(event) => set({ rate: event.target.value })}
      />
      <SelectField
        label="You count in"
        value={fields.unit}
        onChange={(event) => set({ unit: event.target.value as DistanceUnit })}
      >
        <option value="mi">Miles</option>
        <option value="km">Kilometers</option>
      </SelectField>
    </div>
  );
}

type PaidBackProps = PartProps & { name: string; costs: number | null; currency: string };

export function PaidBack({ name, fields, set, costs, currency }: PaidBackProps) {
  const id = useId();
  const markup = parsePercent(fields.markup);
  return (
    <>
      <label className={parts.check} htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          checked={fields.billable}
          onChange={(event) => set({ billable: event.target.checked })}
        />
        {name} pays this back
      </label>
      {fields.billable ? (
        <TextField
          label="Add on top, percent"
          inputMode="decimal"
          placeholder="0"
          hint={
            costs && markup
              ? `They are charged ${formatMoney(chargeOf(costs, markup), currency)}.`
              : "Leave it empty to charge what it cost you."
          }
          value={fields.markup}
          onChange={(event) => set({ markup: event.target.value })}
        />
      ) : null}
    </>
  );
}

export function CategoryField({ fields, set }: PartProps) {
  return (
    <SelectField
      label="Category"
      value={categoryOf(fields)}
      onChange={(event) => set({ category: event.target.value as Category })}
    >
      {CATEGORY_KEYS.map((key) => (
        <option key={key} value={key}>
          {CATEGORIES[key]}
        </option>
      ))}
    </SelectField>
  );
}

export function WhoField({ people, fields, set }: PartProps & { people: Who[] }) {
  return (
    <SelectField label="Who it was for" value={fields.who} onChange={(event) => set({ who: event.target.value })}>
      <option value="">Nobody, it is a cost of my own</option>
      {people.map(({ value, label }) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </SelectField>
  );
}
