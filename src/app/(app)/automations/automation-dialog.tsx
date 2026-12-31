"use client";

import { useState } from "react";
import { parseMoney } from "@/domain/money";
import { RULES, sayRule, type Trigger } from "@/domain/rules";
import type { AutomationRow, Chore } from "@/server/automation-record";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { saveAutomation, tryAutomation } from "./actions";
import styles from "./automations.module.css";

export type Terms = Pick<AutomationRow, "trigger" | "action" | "atLeast">;

const WHEN: Record<Trigger, { choice: string; number: string; usual: number }> = {
  "invoice.overdue": { choice: "an invoice is late", number: "Days late", usual: 7 },
  "project.budget": { choice: "a project is using up its budget", number: "Percent of the budget used", usual: 80 },
  "client.unbilled": { choice: "a client has work not yet billed", number: "Amount not yet billed", usual: 100000 },
  "timer.running": { choice: "a timer keeps running", number: "Hours running", usual: 8 },
};

const THEN: Record<AutomationRow["action"], string> = {
  email_reminder: "email the client a reminder",
  notify_me: "tell me",
  draft_invoice: "draft their invoice",
};

const DAILY_LIMIT = 20;
const LISTED = 3;

const VERBS: Record<AutomationRow["action"], [did: string, todo: string]> = {
  email_reminder: ["Emailed", "email"],
  draft_invoice: ["Drafted", "draft"],
  notify_me: ["Told", "tell"],
};

function whatOf({ action, kind, named }: Chore): string {
  if (!named) return `${action === "notify_me" ? "you " : ""}about something since deleted`;
  const { who, about } = named;
  if (action === "email_reminder") return `${who} about ${about}`;
  if (action === "draft_invoice") return `an invoice for ${who}`;
  // A timer's message goes to the person whose timer it is.
  if (kind === "timer") return `${who} about a timer on ${about}`;
  return `you about ${about ? `${about} for ${who}` : who}`;
}

/** One chore in words: as done, as done in short, and as something still to do. */
export function choreWords(chore: Chore): { did: string; brief: string; todo: string } {
  const [did, todo] = VERBS[chore.action as AutomationRow["action"]];
  const what = whatOf(chore);
  const short = chore.action === "email_reminder" && chore.named ? chore.named.who : what;
  return { did: `${did} ${what}`, brief: `${did} ${short}`, todo: `${todo} ${what}` };
}

function wouldDo({ act, overLimit }: { act: Chore[]; overLimit: number }, dailyLimit: number): string {
  if (!act.length) {
    return overLimit
      ? `It has reached its limit of ${dailyLimit} for today, so ${overLimit} would wait.`
      : "Right now there is nothing for it to do. It will act when something matches.";
  }
  const listed = act.slice(0, LISTED).map((chore) => choreWords(chore).todo);
  if (act.length > LISTED) listed.push(`do ${act.length - LISTED} more`);
  const first = `Right now this would ${new Intl.ListFormat("en-US").format(listed)}.`;
  return overLimit
    ? `${first} ${overLimit} more would wait, because it acts at most ${dailyLimit} times a day.`
    : first;
}

const inBox = ({ trigger, atLeast }: Pick<Terms, "trigger" | "atLeast">) =>
  String(trigger === "client.unbilled" ? atLeast / 100 : atLeast);

/** The number typed for a trigger, or null when it isn't one the rule can use. */
function numberIn(trigger: Trigger, text: string): number | null {
  const number = trigger === "client.unbilled" ? parseMoney(text) : Number(text);
  return number !== null && Number.isSafeInteger(number) && number >= 1 ? number : null;
}

type FormProps = { currency: string; rule?: AutomationRow; start?: Terms; onDone: () => void };
type Props = Omit<FormProps, "onDone"> & { open: boolean; onClose: () => void };

/** Adds an automation, from `start` when one is given, or changes `rule`. */
export function AutomationDialog({ open, onClose, ...form }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title={form.rule ? "Change this automation" : "Add an automation"}>
      <AutomationForm {...form} onDone={onClose} />
    </Dialog>
  );
}

function AutomationForm({ currency, rule, start, onDone }: FormProps) {
  const [fields, setFields] = useState(() => {
    const from = rule ??
      start ?? { trigger: "invoice.overdue" as const, action: "email_reminder" as const, atLeast: 7 };
    return { trigger: from.trigger, action: from.action, amount: inBox(from) };
  });
  const [tried, setTried] = useState<{ of: string; says: string } | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const { run, busy, error } = useAction();

  const { trigger, action } = fields;
  const atLeast = numberIn(trigger, fields.amount);
  const dailyLimit = rule?.dailyLimit ?? DAILY_LIMIT;
  const terms = atLeast === null ? null : { id: rule?.id ?? null, trigger, action, atLeast, dailyLimit };
  const asked = JSON.stringify(terms);
  const shown = terms && tried?.of === asked ? tried.says : null;
  const sentence =
    atLeast === null
      ? null
      : sayRule(
          { trigger, action, conditions: [{ field: RULES[trigger].field, is: "at_least", value: atLeast }] },
          currency,
        );

  const chooseWhen = (next: Trigger) => {
    const usual = { trigger: next, atLeast: WHEN[next].usual };
    setFields({ trigger: next, action: RULES[next].actions[0], amount: inBox(usual) });
    setWrong(null);
  };
  const tryIt = () => {
    if (!terms) {
      const example =
        trigger === "client.unbilled" ? "Enter an amount, such as 1,000." : "Enter a whole number, 1 or more.";
      return setWrong(example);
    }
    run(
      () => tryAutomation(terms),
      (result) => setTried({ of: asked, says: wouldDo(result, dailyLimit) }),
    );
  };
  const save = (switchOn: boolean) => run(() => saveAutomation({ ...terms!, switchOn }), onDone);

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (shown) save(!rule);
        else tryIt();
      }}
    >
      <SelectField label="When" value={trigger} onChange={(event) => chooseWhen(event.target.value as Trigger)}>
        {Object.entries(WHEN).map(([value, { choice }]) => (
          <option key={value} value={value}>
            {choice}
          </option>
        ))}
      </SelectField>
      <TextField
        label={WHEN[trigger].number}
        inputMode={trigger === "client.unbilled" ? "decimal" : "numeric"}
        value={fields.amount}
        error={wrong}
        onChange={(event) => {
          setFields({ ...fields, amount: event.target.value });
          setWrong(null);
        }}
      />
      <SelectField
        label="Then"
        value={action}
        onChange={(event) => setFields({ ...fields, action: event.target.value as AutomationRow["action"] })}
      >
        {RULES[trigger].actions.map((value) => (
          <option key={value} value={value}>
            {THEN[value]}
          </option>
        ))}
      </SelectField>
      {sentence ? <p className={styles.sentence}>{sentence}</p> : null}
      <div role="status">
        {shown ? (
          <div className={styles.tried}>
            <p>{shown}</p>
            <small>While it is on, it runs once a night.</small>
          </div>
        ) : null}
      </div>
      <Problem>{error}</Problem>
      <Buttons tried={Boolean(shown)} rule={rule} busy={busy} save={save} />
    </form>
  );
}

type ButtonsProps = { tried: boolean; rule?: AutomationRow; busy: boolean; save: (switchOn: boolean) => void };

/** Nothing can be saved before it was tried. The main button is the form's own. */
function Buttons({ tried, rule, busy, save }: ButtonsProps) {
  const main = !tried ? "Show what it would do" : rule ? "Save changes" : "Switch it on";
  return (
    <div className={styles.buttons}>
      <Button look="main" type="submit" disabled={busy}>
        {main}
      </Button>
      {tried && !rule?.enabled ? (
        <Button disabled={busy} onClick={() => save(Boolean(rule))}>
          {rule ? "Switch it on" : "Save it switched off"}
        </Button>
      ) : null}
    </div>
  );
}
