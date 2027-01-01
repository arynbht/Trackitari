import { useId, useState, type ComponentProps, type ReactNode } from "react";
import type { Result } from "@/data/refusal";
import type { Settings } from "@/data/settings";
import { typedDistanceRate } from "@/domain/drive";
import { Button } from "@/ui/button";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { typedAmount } from "../clients/project-dialog";
import { saveBusiness, saveCharging, saveDriving, saveYou } from "./actions";
import styles from "./settings.module.css";

type Props = { settings: Settings; timeZones: string[]; currencies: { code: string; name: string }[] };

export function SettingsForms({ settings, timeZones, currencies }: Props) {
  return (
    <>
      <YouForm settings={settings} timeZones={timeZones} />
      <BusinessForm settings={settings} />
      <ChargingForm settings={settings} currencies={currencies} />
      <DrivingForm settings={settings} />
    </>
  );
}

function YouForm({ settings, timeZones }: Pick<Props, "settings" | "timeZones">) {
  const { person, email, timezone } = settings;
  const form = useSettingsForm({ person, email, timezone }, saveYou);
  return (
    <Part title="You" button="Save your details" form={form}>
      <TextField label="Your name" autoComplete="name" maxLength={120} {...form.field("person")} />
      <TextField label="Email" type="email" autoComplete="email" {...form.field("email")} />
      <TimeZoneField
        label="Time zone"
        zones={timeZones}
        hint="Days of work start and end by this clock."
        {...form.field("timezone")}
      />
    </Part>
  );
}

function BusinessForm({ settings: { name, address } }: Pick<Props, "settings">) {
  const form = useSettingsForm({ name, address }, saveBusiness);
  return (
    <Part title="Business" button="Save business" form={form}>
      <TextField
        label="Business name"
        maxLength={120}
        hint="Leave it empty if you work under your own name."
        {...form.field("name")}
      />
      <TextArea label="Address" maxLength={2000} {...form.field("address")} />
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

function ChargingForm({ settings, currencies }: Pick<Props, "settings" | "currencies">) {
  const { rateCents, currency, roundMinutes, paymentTermsDays } = settings;
  const form = useSettingsForm(
    {
      rateCents: typedAmount(rateCents),
      currency,
      roundMinutes: String(roundMinutes ?? 1),
      paymentTermsDays: String(paymentTermsDays),
    },
    saveCharging,
  );
  return (
    <Part title="What you charge" button="Save what you charge" form={form}>
      <TextField
        label="Usual hourly rate"
        inputMode="decimal"
        hint="For clients without their own rate. Time already logged keeps its rate."
        {...form.field("rateCents")}
      />
      <SelectField
        label="Currency"
        hint="Amounts already logged are not converted. Fixed amounts in an accepted estimate can only be billed while its currency is set here."
        {...form.field("currency")}
      >
        {currencies.map(({ code, name }) => (
          <option key={code} value={code}>
            {code}, {name}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Round what is charged"
        hint="Each entry on its own. What was worked stays as it was, and so does time already logged. A client can have their own rule."
        {...form.field("roundMinutes")}
      >
        {STEPS.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </SelectField>
      <TextField label="Days to pay" inputMode="numeric" {...form.field("paymentTermsDays")} />
    </Part>
  );
}

function DrivingForm({ settings: { distanceUnit, distanceRate } }: Pick<Props, "settings">) {
  const form = useSettingsForm({ distanceUnit, distanceRate: typedDistanceRate(distanceRate) }, saveDriving);
  return (
    <Part title="Driving" button="Save driving" form={form}>
      <SelectField label="You count in" {...form.field("distanceUnit")}>
        <option value="mi">Miles</option>
        <option value="km">Kilometers</option>
      </SelectField>
      <TextField
        label="What each one comes to"
        inputMode="decimal"
        placeholder="0.70"
        hint="Your tax office may set a rate each year. Drives already written down keep theirs."
        {...form.field("distanceRate")}
      />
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
