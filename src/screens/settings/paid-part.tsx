import { useState } from "react";
import { loadBank, newestInvoice } from "@/data/bank";
import type { Tx } from "@/data/db";
import { loadSettings } from "@/data/settings";
import { bankFields, countryOf, type Bank, type BankNumber } from "@/domain/bank";
import { useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { SelectField, TextField } from "@/ui/field";
import { Link } from "@/ui/link";
import { Problem } from "@/ui/notice";
import { Part, PartActs, PartForm, wide } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { NumberInputs, type NumberValues } from "./number-inputs";
import { savePaid } from "./paid-actions";

const COUNTRIES = countries();

/** Intl has no list of countries, so this asks it about every pair of letters. Old codes are left out. */
function countries() {
  const names = new Intl.DisplayNames("en-US", { type: "region", fallback: "none" });
  const notCountries = ["EU", "EZ", "QO", "UN", "XA", "XB", "ZZ"];
  const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  return letters
    .flatMap((first) => letters.map((second) => first + second))
    .filter(
      (code) => !notCountries.includes(code) && new Intl.Locale("und", { region: code }).toString() === `und-${code}`,
    )
    .flatMap((code) => {
      const name = names.of(code);
      return name ? [{ code, name }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function load(tx: Tx) {
  return {
    bank: await loadBank(tx),
    settings: await loadSettings(tx),
    newest: await newestInvoice(tx),
  };
}

export function PaidPart() {
  const { data, problem } = useLoad(load);
  return (
    <Part
      title="How you get paid"
      why="Printed at the bottom of every invoice. Kept in your data file, and nowhere else."
    >
      <Problem>{problem}</Problem>
      {data ? <PaidForm {...data} /> : null}
    </Part>
  );
}

function PaidForm({ bank, settings, newest }: Awaited<ReturnType<typeof load>>) {
  const form = usePaidForm({
    ...bank,
    country: bank.country || countryOf(navigator.language),
    nextInvoice: String(settings.nextInvoice),
    invoicePrefix: settings.invoicePrefix,
    invoiceDigits: String(settings.invoiceDigits),
  });
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        form.submit();
      }}
    >
      <BankInputs country={form.values.country} field={form.field} />
      <NumberInputs values={form.values} field={form.field} />
      <Problem>{form.error}</Problem>
      <PartActs>
        <Button type="submit" look="main" disabled={form.saving}>
          Save
        </Button>
        {newest ? (
          <Link
            href={`/money/${newest}`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              minHeight: 44,
              color: "var(--ink)",
              fontWeight: 650,
            }}
          >
            See it on an invoice
          </Link>
        ) : null}
        <b role="status">{form.saved ? "Saved" : ""}</b>
      </PartActs>
      <p style={{ marginTop: 12, color: "var(--sub)", fontSize: 13 }}>
        An invoice keeps the details it was made with. Changing them here changes new ones only.
      </p>
    </form>
  );
}

type Values = Bank & NumberValues;
type Field = ReturnType<typeof usePaidForm>["field"];

/** What the form holds, and how its last save went. "Saved" lasts until something changes. */
function usePaidForm(initial: Values) {
  const [values, setValues] = useState(initial);
  const [saved, setSaved] = useState<Values | null>(null);
  const { run, busy, error } = useAction();
  return {
    values,
    saving: busy,
    saved: !error && saved === values,
    error,
    field: (name: keyof Values) => ({
      value: values[name],
      onChange: (event: { target: { value: string } }) => setValues({ ...values, [name]: event.target.value }),
    }),
    submit: () =>
      run(
        () => savePaid(values),
        () => setSaved(values),
      ),
  };
}

function BankInputs({ country, field }: { country: string; field: Field }) {
  const { bankCode, accountNumber, accountTypes } = bankFields(country);
  return (
    <PartForm>
      <SelectField
        label="Your bank is in"
        className={wide}
        hint="Decides what a bank there asks for"
        {...field("country")}
      >
        <option value="">Choose a country</option>
        {COUNTRIES.map(({ code, name }) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </SelectField>
      <TextField label="Account name" maxLength={160} {...field("accountName")} />
      <TextField label="Bank" maxLength={160} {...field("bankName")} />
      <NumberField asks={bankCode} {...field("bankCode")} />
      <NumberField asks={accountNumber} {...field("accountNumber")} />
      {accountTypes.length ? <AccountType types={accountTypes} {...field("accountType")} /> : null}
      <TextField
        label="Anything else they should know"
        className={wide}
        maxLength={500}
        placeholder="Checks go to the address above"
        {...field("extra")}
      />
    </PartForm>
  );
}

type Held = ReturnType<Field>;

function NumberField({ asks, ...input }: { asks: BankNumber } & Held) {
  return <TextField label={asks.label} hint={asks.hint} autoComplete="off" spellCheck={false} {...input} />;
}

function AccountType({ types, ...select }: { types: string[] } & Held) {
  return (
    <SelectField label="Account type" {...select}>
      <option value="">Leave it off</option>
      {types.map((type) => (
        <option key={type}>{type}</option>
      ))}
    </SelectField>
  );
}
