import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { formatMoney } from "@/domain/money";
import { requireMember, type Member } from "@/server/member";
import { loadSettings, type Settings } from "@/server/settings";
import { PageTop } from "@/ui/page-top";
import { SettingsForms } from "./settings-forms";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const member = await requireMember();
  const settings = await asUser(member.userId, (tx) => loadSettings(tx, member));

  return (
    <main>
      <PageTop here="/settings" title={headline(settings, member)} />
      <SettingsForms {...settings} timeZones={timeZones()} currencies={currencies()} />
    </main>
  );
}

function headline({ business }: Settings, { workspaceName, currency }: Member): string {
  if (!business) return `Your own settings at ${workspaceName}.`;
  return business.defaultRateCents === null
    ? "You have no usual hourly rate yet."
    : `Your usual rate is ${formatMoney(business.defaultRateCents, currency)} an hour.`;
}

/** Listed on the server, so the browser draws the same options. Intl's list leaves out UTC. */
const timeZones = () => ["UTC", ...Intl.supportedValuesOf("timeZone")];

function currencies() {
  const names = new Intl.DisplayNames("en-US", { type: "currency" });
  return Intl.supportedValuesOf("currency").map((code) => ({ code, name: names.of(code) ?? code }));
}
