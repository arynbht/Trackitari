"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { Button } from "@/ui/button";
import { useAction } from "@/ui/use-action";
import { draft } from "./actions";
import styles from "./money.module.css";

/** Puts what a client hasn't been billed for on a draft, and opens it. */
export function DraftButton({ clientId, clientName }: { clientId: string; clientName: string }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  return (
    <>
      <Button
        disabled={busy}
        aria-label={`Draft an invoice for ${clientName}`}
        onClick={() =>
          run(
            () => draft(clientId),
            (id) => router.push(`/money/${id}` as Route),
          )
        }
      >
        Draft invoice
      </Button>
      {error ? (
        <small role="alert" className={styles.wrong}>
          {error}
        </small>
      ) : null}
    </>
  );
}
