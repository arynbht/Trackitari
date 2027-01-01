import { loadSettings, type Settings } from "@/data/settings";
import { CURRENCIES, formatMoney } from "@/domain/money";
import { useLoad } from "@/ui/app";
import { Link } from "@/ui/link";
import { PageTop } from "@/ui/page-top";
import { Part } from "@/ui/part";
import { Unread } from "@/ui/unread";
import { DataPart } from "./data-part";
import { LookPart } from "./look-part";
import { PaidPart } from "./paid-part";
import { RemindPart } from "./remind-part";
import { SettingsForms } from "./settings-forms";
import { WeekPart } from "./week-part";

/** Intl's list leaves out UTC. */
const TIME_ZONES = ["UTC", ...Intl.supportedValuesOf("timeZone")];
const NAMES = new Intl.DisplayNames("en-US", { type: "currency" });
const CHOICES = CURRENCIES.map((code) => ({ code, name: NAMES.of(code) ?? code }));

export function SettingsScreen() {
  const { data: settings, problem } = useLoad(loadSettings);
  if (!settings) return <Unread here="/settings" problem={problem} />;
  return (
    <main>
      <PageTop here="/settings" title={headline(settings)} />
      <SettingsForms settings={settings} timeZones={TIME_ZONES} currencies={CHOICES} />
      <PaidPart />
      <WeekPart settings={settings} />
      <RemindPart settings={settings} />
      <Part title="Tools" why="Commits, Claude Code and your calendar can fill in your day.">
        <Link href="/settings/tools">Connect your tools</Link>
      </Part>
      <Part title="Old hours and clients" why="From another time tracker or a spreadsheet.">
        <Link href="/import">Bring in a file</Link>
      </Part>
      <Part title="Copies of your data" why="One is made every day.">
        <Link href="/settings/backups">See your copies</Link>
      </Part>
      <DataPart />
      <LookPart />
    </main>
  );
}

const headline = ({ rateCents, currency }: Settings) =>
  rateCents === null
    ? "You have no usual hourly rate yet."
    : `Your usual rate is ${formatMoney(rateCents, currency)} an hour.`;
