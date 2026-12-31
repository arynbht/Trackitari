import type { Metadata } from "next";
import { cookies } from "next/headers";
import { asUser } from "@/db/client";
import { CURRENCIES, formatMoney } from "@/domain/money";
import { env } from "@/server/env";
import { LOOK_COOKIE, lookFrom } from "@/server/look";
import { requireMember, type Member } from "@/server/member";
import { appsOf } from "@/server/second-step";
import { takesCards } from "@/server/stripe";
import { loadSettings, type Settings } from "@/server/settings";
import { workspacesOf } from "@/server/workspaces";
import { Button } from "@/ui/button";
import { CopyLink } from "@/ui/copy-link";
import { Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { LookPart } from "./look-part";
import { NotesPart } from "./notes-part";
import { SecondStepPart } from "./second-step-part";
import { SettingsForms } from "./settings-forms";
import styles from "./settings.module.css";
import { WorkspacesPart } from "./workspaces-part";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const member = await requireMember();
  const { settings, workspaces } = await asUser(member.userId, async (tx) => ({
    settings: await loadSettings(tx, member),
    workspaces: await workspacesOf(tx, member.userId),
  }));
  const look = lookFrom((await cookies()).get(LOOK_COOKIE)?.value);

  return (
    <main>
      <PageTop here="/settings" title={headline(settings, member)} />
      <SettingsForms {...settings} timeZones={timeZones()} currencies={currencies()} />
      {settings.business && !env.demo ? <CardPayments workspaceId={member.workspaceId} /> : null}
      {settings.business ? <NotesPart on={settings.business.claudeNotes} ready={env.claude !== null} /> : null}
      <LookPart look={look} />
      {env.demo ? null : (
        <>
          <WorkspacesPart mine={workspaces} open={member.workspaceId} />
          <SecondStepPart apps={await appsOf()} />
          <Devices ended={(await searchParams).devices} />
        </>
      )}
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
function Devices({ ended }: { ended: unknown }) {
  return (
    <section className={styles.part}>
      <h2>Devices</h2>
      <form action="/sign-out" method="post" className={styles.form}>
        <p>
          Lost a device, or used one that isn&apos;t yours? Sign out there from here. It stops working within an hour.
        </p>
        {ended === "ended" ? <p role="status">Signed out on your other devices.</p> : null}
        {ended === "failed" ? <Problem>Your other devices are still signed in. Try again.</Problem> : null}
        <div className={styles.save}>
          <Button type="submit" name="where" value="elsewhere">
            Sign out my other devices
          </Button>
          <Button look="text" type="submit" name="where" value="everywhere">
            Sign out everywhere, here too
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
  return CURRENCIES.map((code) => ({ code, name: names.of(code) ?? code }));
}
