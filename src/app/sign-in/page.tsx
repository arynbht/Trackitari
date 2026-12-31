import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signInStep } from "@/server/member";
import { afterSignIn, inviteFrom } from "./after";
import { SecondStep, SignInForm } from "./sign-in-form";
import styles from "./sign-in.module.css";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const invite = inviteFrom((await searchParams).join);
  const { step } = await signInStep();
  if (step === "in") redirect(afterSignIn(invite));
  return (
    <main className={styles.page}>
      <section className={`field ${styles.story}`}>
        <b className={styles.brand}>Trackitari</b>
        <h1 className={styles.title}>
          <span>Every hour you work gets billed.</span>
          <span className={styles.yellow}>Every bill gets paid.</span>
        </h1>
        <div className={styles.skyline} aria-hidden="true">
          <i style={{ height: "78%", flexGrow: 3, background: "var(--sun)" }} />
          <i style={{ height: "54%", flexGrow: 3, background: "var(--coral)" }} />
          <i className={styles.hole} style={{ height: "78%", flexGrow: 1.3 }} />
          <i style={{ height: "68%", flexGrow: 2.6, background: "var(--sky)" }} />
        </div>
      </section>
      <section className={styles.form}>
        {step === "code" ? <SecondStep invite={invite} /> : <SignInForm invite={invite} />}
      </section>
    </main>
  );
}
