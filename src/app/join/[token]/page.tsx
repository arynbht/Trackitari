import type { Metadata, Route } from "next";
import { notFound, redirect } from "next/navigation";
import styles from "@/app/sign-in/sign-in.module.css";
import { asUser } from "@/db/client";
import { personOf, TOKEN } from "@/server/join";
import { currentUserId } from "@/server/member";
import { JoinForm } from "./join-form";

export const metadata: Metadata = { title: "Join a team", referrer: "no-referrer" };

export default async function JoinPage({ params }: PageProps<"/join/[token]">) {
  const { token } = await params;
  if (!TOKEN.test(token)) notFound();
  const userId = await currentUserId();
  if (!userId) redirect(`/sign-in?join=${token}` as Route);
  const person = await asUser(userId, (tx) => personOf(tx, userId));
  if (!person) redirect("/sign-in");
  return (
    <main className={styles.page}>
      <section className={`field ${styles.story}`}>
        <b className={styles.brand}>Trackitari</b>
        <h1 className={styles.title}>You have been invited to track time with a team.</h1>
      </section>
      <section className={styles.form}>
        <JoinForm token={token} email={person.email} named={person.name !== ""} />
      </section>
    </main>
  );
}
