import { useEffect, useState, type FormEvent } from "react";
import { regionCurrency, usualCurrency } from "@/data/start";
import { CURRENCIES, formatMoney, parseMoney } from "@/domain/money";
import { Button } from "@/ui/button";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { Part, PartForm, wide } from "@/ui/part";
import { go } from "@/ui/route";
import { useAction } from "@/ui/use-action";
import { CalendarPart } from "../tools/calendar-part";
import type { ComingClient } from "../tools/folder-actions";
import { FolderPart } from "../tools/folder-part";
import { SessionPart } from "../tools/session-part";
import { computer, keepThisClock, startMyDay, type TypedStart } from "./start-actions";
import s from "./start.module.css";

const FORM = "start";

const NAMES = new Intl.DisplayNames("en-US", { type: "currency" });
const CHOICES = CURRENCIES.map((code) => ({ code, name: NAMES.of(code) ?? code })).sort((a, b) =>
  a.name.localeCompare(b.name),
);

const COLORS = [
  { value: "sun", label: "Yellow" },
  { value: "coral", label: "Coral" },
  { value: "sky", label: "Sky" },
  { value: "mint", label: "Mint" },
  { value: "lilac", label: "Lilac" },
  { value: "sand", label: "Sand" },
];

type Field = (name: Exclude<keyof TypedStart, "folderIds">) => {
  value: string;
  onChange: (event: { target: { value: string } }) => void;
};

/** What someone sees before anything else, once. */
export function StartScreen() {
  const [typed, setTyped] = useState<TypedStart>(() => ({
    name: "",
    rate: "",
    currency: usualCurrency(computer().locale),
    clientName: "",
    clientRate: "",
    color: "sun",
    folderIds: [],
  }));
  const { run, busy, error } = useAction();
  useEffect(() => void keepThisClock(null), []);

  const field: Field = (name) => ({
    value: typed[name],
    onChange: (event) => setTyped((before) => ({ ...before, [name]: event.target.value })),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(
      () => startMyDay(typed),
      () => {
        // An empty address is already `/today`, so the scroll on a new page doesn't run.
        window.scrollTo(0, 0);
        go("#/today");
      },
    );
  };

  return (
    <main>
      <Hello typed={typed} />
      <form id={FORM} onSubmit={submit} noValidate>
        <You field={field} currency={typed.currency} />
        <FirstClient field={field} usualRate={typed.rate.trim()} />
      </form>
      <Tools
        coming={{
          name: typed.clientName.trim() || "Your first client",
          folderIds: typed.folderIds,
          onChange: (folderIds) => setTyped((before) => ({ ...before, folderIds })),
        }}
      />
      <div className={s.go}>
        <Button type="submit" form={FORM} look="main" disabled={busy}>
          Start my day
        </Button>
        <Problem>{error}</Problem>
        <p>Everything stays in one file on this computer. There is no account, and your work isn’t sent anywhere.</p>
      </div>
    </main>
  );
}

/** The dark field: what a block is, and the first one as it will look. */
function Hello({ typed }: { typed: TypedStart }) {
  const usual = parseMoney(typed.rate);
  const own = parseMoney(typed.clientRate ?? "");
  const headlineRate = usual ?? own;
  const blockRate = own ?? usual;
  const money = (cents: number) => formatMoney(cents, typed.currency);
  return (
    <header className={`field ${s.top}`}>
      <div className={s.bar}>
        <b className={s.brand}>Trackitari</b>
      </div>
      <div className={s.hello}>
        <div>
          <h1>
            <span>Every hour becomes a block.</span>
            <span className={s.yours}>
              {headlineRate === null ? "Say what an hour costs." : `Yours start at ${money(headlineRate)}.`}
            </span>
          </h1>
          <p className={s.lead}>
            Wider is longer and taller is a higher rate, so its area is the money. Fill in what you know. All of it can
            wait or change later.
          </p>
        </div>
        <div className={s.sky} aria-hidden="true">
          <small>9 am</small>
          <small>10 am</small>
          <div className={s.block} style={{ background: `var(--${typed.color})` }} data-testid="block">
            <b>{typed.clientName.trim() || "Your client"}</b>
            {blockRate === null ? null : (
              <>
                <strong>{money(blockRate)}</strong>
                <span>1:00 at {money(blockRate)}</span>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

function You({ field, currency }: { field: Field; currency: string }) {
  const fromRegion = currency === regionCurrency(computer().locale);
  return (
    <Part title="You" why="This goes at the top of your invoices.">
      <PartForm>
        <TextField
          className={wide}
          label="Your name or business"
          autoComplete="organization"
          maxLength={120}
          {...field("name")}
        />
        <TextField label="Usual rate an hour" inputMode="decimal" autoComplete="off" {...field("rate")} />
        <SelectField
          label="Currency"
          hint={fromRegion ? "From this computer’s region" : undefined}
          {...field("currency")}
        >
          {CHOICES.map(({ code, name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </SelectField>
      </PartForm>
    </Part>
  );
}

function FirstClient({ field, usualRate }: { field: Field; usualRate: string }) {
  const color = field("color");
  return (
    <Part title="Your first client" why="A client keeps one colour everywhere.">
      <PartForm>
        <TextField label="Name" autoComplete="off" maxLength={160} {...field("clientName")} />
        <TextField
          label="Rate an hour"
          inputMode="decimal"
          autoComplete="off"
          placeholder={usualRate ? `Your usual, ${usualRate}` : "Your usual"}
          {...field("clientRate")}
        />
        <fieldset className={`${s.colours} ${wide}`}>
          <legend>Colour</legend>
          {COLORS.map(({ value, label }) => (
            <input
              key={value}
              type="radio"
              name="color"
              aria-label={label}
              value={value}
              checked={color.value === value}
              onChange={color.onChange}
              style={{ background: `var(--${value})` }}
            />
          ))}
        </fieldset>
      </PartForm>
    </Part>
  );
}

/** The same three parts as the Tools page. Each saves for itself, so they sit outside the form. */
function Tools({ coming }: { coming: ComingClient }) {
  return (
    <div className={s.tools}>
      <div className={s.toolsHead}>
        <h2>Tools on this computer</h2>
        <p>They fill in your day, so you type less. Each is off until you turn it on.</p>
      </div>
      <FolderPart coming={coming} />
      <SessionPart />
      <CalendarPart />
    </div>
  );
}
