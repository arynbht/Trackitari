"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { ClientChoice as Client } from "@/server/reports/client-work";
import { SelectField } from "@/ui/field";
import styles from "./client-choice.module.css";

type Props = { clients: Client[]; client: string; money: boolean; when: string };

/** Which client the report is for, and whether it says what the work costs. */
export function ClientChoice({ clients, client, money, when }: Props) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const show = (next: { client: string; money: boolean }) =>
    start(() => router.push(`/reports/client?client=${next.client}${next.money ? "&money=yes" : ""}&${when}` as Route));
  return (
    <div className={styles.choice} aria-busy={busy}>
      <SelectField
        label="Client"
        value={client}
        onChange={(event) => show({ client: event.target.value, money })}
        className={styles.client}
      >
        {clients.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
      <label className={styles.money}>
        <input type="checkbox" checked={money} onChange={(event) => show({ client, money: event.target.checked })} />
        Show what the work costs
      </label>
    </div>
  );
}
