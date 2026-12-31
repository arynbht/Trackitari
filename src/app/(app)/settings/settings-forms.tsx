"use client";

import { useId, useState, type ComponentProps, type ReactNode } from "react";
import type { Result } from "@/server/action";
import type { ProfileSettings, Settings } from "@/server/settings";
import { Button } from "@/ui/button";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { mileRateText } from "@/domain/money";
import { saveBusiness, saveInvoices, saveTime, saveYou } from "./actions";
import styles from "./settings.module.css";

type Business = NonNullable<Settings["business"]>;
type Choices = { timeZones: string[]; currencies: { code: string; name: string }[] };

export function SettingsForms({ profile, business, timeZones, currencies }: Settings & Choices) {
  return (
    <>
      <YouForm profile={profile} timeZones={timeZones} />
      {business ? (
        <>
          <BusinessForm business={business} timeZones={timeZones} currencies={currencies} />
          <TimeForm business={business} />
          <InvoiceForm business={business} />
        </>
      ) : null}
    </>
  );
}

function YouForm({ profile, timeZones }: { profile: ProfileSettings; timeZones: string[] }) {
  const form = useSettingsForm(profile, saveYou);
  return (
    <Part title="You" button="Save your details" form={form}>
      <TextField label="Your name" autoComplete="name" required maxLength={120} {...form.field("name")} />
      <TimeZoneField label="Your time zone" zones={timeZones} {...form.field("timezone")} />
      <TextField
        label="GitHub username"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={39}
        hint="So your commits count as yours."
        {...form.field("githubLogin")}
      />
    </Part>
  );
}

function BusinessForm({ business, timeZones, currencies }: { business: Business } & Choices) {
  const form = useSettingsForm(
    {
      name: business.name,
      address: business.address,
      currency: business.currency,
      timezone: business.timezone,
      rate: business.defaultRateCents === null ? "" : String(business.defaultRateCents / 100),
    },
    saveBusiness,
  );
  return (
    <Part title="Business" button="Save business" form={form}>
      <TextField label="Business name" required maxLength={120} {...form.field("name")} />
      <TextArea label="Address" maxLength={2000} {...form.field("address")} />
      <SelectField label="Currency" hint="Amounts already logged are not converted." {...form.field("currency")}>
        {currencies.map(({ code, name }) => (
          <option key={code} value={code}>
            {code}, {name}
          </option>
        ))}
      </SelectField>
      <TimeZoneField
        label="Business time zone"
        zones={timeZones}
        hint="Days of work start and end by this clock."
        {...form.field("timezone")}
      />
      <TextField
        label="Usual hourly rate"
        inputMode="decimal"
        hint="For clients without their own rate. Time already logged keeps its rate."
        {...form.field("rate")}
      />
    </Part>
  );
}

const STEPS = [
  ["1", "Never, charge to the minute"],
  ["5", "Up to 5 minutes"],
  ["6", "Up to 6 minutes, a tenth of an hour"],
  ["10", "Up to 10 minutes"],
  ["15", "Up to 15 minutes"],
  ["30", "Up to half an hour"],
  ["60", "Up to an hour"],
] as const;

function TimeForm({ business }: { business: Business }) {
  const form = useSettingsForm<{ round: string; mileRate: string }>(
    {
      round: String(business.roundMinutes ?? 1),
      mileRate: business.mileRateTenths === null ? "" : mileRateText(business.mileRateTenths),
    },
    saveTime,
  );
  return (
    <Part title="Time and travel" button="Save time and travel" form={form}>
      <SelectField
        label="Round what is charged"
        hint="Each entry on its own. What was worked stays as it was, and so does time already logged. A client can have their own rule."
        {...form.field("round")}
      >
        {STEPS.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </SelectField>
      <TextField
        label="What a mile pays"
        inputMode="decimal"
        hint="For driving added as an expense, such as 0.70."
        {...form.field("mileRate")}
      />
    </Part>
  );
}

function InvoiceForm({ business }: { business: Business }) {
  const form = useSettingsForm(
    {
      paymentDays: String(business.paymentTermsDays),
      invoicePrefix: business.invoicePrefix,
      invoiceFooter: business.invoiceFooter,
    },
    saveInvoices,
  );
  const next = form.values.invoicePrefix + String(business.nextInvoiceNumber).padStart(4, "0");
  return (
    <Part title="Invoices" button="Save invoices" form={form}>
      <TextField label="Days to pay" inputMode="numeric" {...form.field("paymentDays")} />
      <TextField
        label="Invoice number prefix"
        maxLength={12}
        hint={`Your next invoice is ${next}.`}
        {...form.field("invoicePrefix")}
      />
      <TextArea label="Invoice footer" maxLength={2000} {...form.field("invoiceFooter")} />
    </Part>
  );
}

/** What one part holds, and how its last save went. "Saved" lasts until something changes. */
function useSettingsForm<T extends Record<string, string>>(
  initial: T,
  save: (values: never) => Promise<Result<unknown>>,
) {
  const [values, setValues] = useState(initial);
  const [saved, setSaved] = useState<T | null>(null);
  const { run, busy, error } = useAction();
  return {
    values,
    saving: busy,
    saved: !error && saved === values,
    error,
    field: (name: keyof T) => ({
      value: values[name],
      onChange: (event: { target: { value: string } }) => setValues({ ...values, [name]: event.target.value }),
    }),
    submit: () =>
      run(
        () => save(values as never),
        () => setSaved(values),
      ),
  };
}

type PartProps = {
  title: string;
  button: string;
  form: { submit: () => void; saving: boolean; saved: boolean; error?: string | null };
  children: ReactNode;
};

function Part({ title, button, form, children }: PartProps) {
  const id = useId();
  return (
    <section className={styles.part} aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <form
        className={styles.form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          form.submit();
        }}
      >
        {children}
        <Problem>{form.error}</Problem>
        <div className={styles.save}>
          <Button type="submit" disabled={form.saving}>
            {button}
          </Button>
          <span role="status">{form.saved ? "Saved" : ""}</span>
        </div>
      </form>
    </section>
  );
}

function TimeZoneField({
  zones,
  ...select
}: { zones: string[] } & Omit<ComponentProps<typeof SelectField>, "children">) {
  const chosen = String(select.value);
  const options = zones.includes(chosen) ? zones : [chosen, ...zones];
  return (
    <SelectField {...select}>
      {options.map((zone) => (
        <option key={zone}>{zone}</option>
      ))}
    </SelectField>
  );
}

function TextArea({ label, ...area }: { label: string } & ComponentProps<"textarea">) {
  const id = useId();
  return (
    <div className={styles.area}>
      <label htmlFor={id}>{label}</label>
      <textarea id={id} rows={3} {...area} />
    </div>
  );
}
