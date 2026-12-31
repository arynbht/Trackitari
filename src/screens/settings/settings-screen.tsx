import { loadSettings, type Settings } from "@/data/settings";
import { CURRENCIES, formatMoney } from "@/domain/money";
import { useLoad } from "@/ui/app";
import { PageTop } from "@/ui/page-top";
import { Unread } from "@/ui/unread";
import { LookPart } from "./look-part";
import { SettingsForms } from "./settings-forms";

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
      <LookPart />
    </main>
  );
}

const headline = ({ rateCents, currency }: Settings) =>
  rateCents === null
    ? "You have no usual hourly rate yet."
    : `Your usual rate is ${formatMoney(rateCents, currency)} an hour.`;
