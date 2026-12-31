import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUserId } from "@/server/member";
import styles from "../sign-in/sign-in.module.css";
import { WelcomeForm } from "./welcome-form";

export const metadata: Metadata = { title: "Welcome" };

/** Shown once, to someone who is signed in and has no workspace yet. */
export default async function WelcomePage() {
  if (!(await currentUserId())) redirect("/sign-in");
  return (
    <main className={styles.page}>
      <section className={`field ${styles.story}`}>
        <b className={styles.brand}>Trackitari</b>
        <h1 className={styles.title}>What do you call your business?</h1>
      </section>
      <section className={styles.form}>
        <WelcomeForm />
      </section>
    </main>
  );
}
