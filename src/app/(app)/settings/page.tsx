import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { formatMoney } from "@/domain/money";
import { env } from "@/server/env";
import { requireMember, type Member } from "@/server/member";
import { takesCards } from "@/server/stripe";
import { loadSettings, type Settings } from "@/server/settings";
import { Button } from "@/ui/button";
import { CopyLink } from "@/ui/copy-link";
import { PageTop } from "@/ui/page-top";
import { SettingsForms } from "./settings-forms";
import styles from "./settings.module.css";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const member = await requireMember();
  const settings = await asUser(member.userId, (tx) => loadSettings(tx, member));

  return (
    <main>
      <PageTop here="/settings" title={headline(settings, member)} />
      <SettingsForms {...settings} timeZones={timeZones()} currencies={currencies()} />
      {settings.business && !env.demo ? <CardPayments workspaceId={member.workspaceId} /> : null}
      {env.demo ? null : <Devices />}
    </main>
  );
}

/** Which keys to add to take cards, or that they are in place. They are secrets, so never typed in here. */
function CardPayments({ workspaceId }: { workspaceId: string }) {
  return (
    <section className={styles.part}>
      <h2>Card payments</h2>
      {takesCards(workspaceId) ? (
        <p>Clients can pay by card on their page. The money goes to your Stripe account.</p>
      ) : (
        <div className={styles.form}>
          <p>
            Off. To let clients pay by card, add your Stripe keys where the app is hosted, with this workspace&apos;s id
            as STRIPE_WORKSPACE_ID.
          </p>
          <CopyLink label="Workspace id" url={workspaceId} />
        </div>
      )}
    </section>
  );
}

/** For a lost phone or a shared computer. */
function Devices() {
  return (
    <section className={styles.part}>
      <h2>Devices</h2>
      <form action="/sign-out" method="post" className={styles.form}>
        <p>Lost a device? This signs you out on all of them, this one too. The others stop working within an hour.</p>
        <div className={styles.save}>
          <Button type="submit" name="where" value="everywhere">
            Sign out everywhere
          </Button>
        </div>
      </form>
    </section>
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
