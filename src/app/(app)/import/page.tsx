import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { formatDate, formatMinutes, localDate } from "@/domain/time";
import { clientNames, listImports } from "@/server/imports";
import { requireMember } from "@/server/member";
import { Empty } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import styles from "./import.module.css";
import { ImportSteps } from "./import-steps";

export const metadata: Metadata = { title: "Import" };

export default async function ImportPage() {
  const member = await requireMember();
  if (!member.canManage) {
    return (
      <main>
        <PageTop here="/import" title="Hours from a spreadsheet." />
        <section className={styles.step}>
          <Empty>Only an owner or a manager can bring in a file. Ask one of them to do it for you.</Empty>
        </section>
      </main>
    );
  }

  const { clients, past } = await asUser(member.userId, async (tx) => ({
    clients: await clientNames(tx, member),
    past: await listImports(tx, member),
  }));
  const minutes = past.reduce((sum, file) => sum + file.minutes, 0);

  return (
    <main>
      <PageTop
        here="/import"
        title={
          minutes
            ? `${formatMinutes(minutes)} of logged time came from files.`
            : "Bring in hours you logged somewhere else."
        }
      />
      <ImportSteps
        clients={clients}
        past={past.map(({ createdAt, undoneAt, ...file }) => ({
          ...file,
          on: formatDate(localDate(createdAt, member.timezone)),
          undone: undoneAt !== null,
        }))}
      />
    </main>
  );
}
