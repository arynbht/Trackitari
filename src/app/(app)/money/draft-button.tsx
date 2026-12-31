"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { Button } from "@/ui/button";
import { useAction } from "@/ui/use-action";
import { draft } from "./actions";
import styles from "./money.module.css";

type Props = {
  clientId: string;
  clientName: string;
  look?: ComponentProps<typeof Button>["look"];
  children?: string;
};

/** Puts what a client hasn't been billed for on a draft, and opens it. */
export function DraftButton({ clientId, clientName, look, children = "Draft invoice" }: Props) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  return (
    <>
      <Button
        look={look}
        disabled={busy}
        aria-label={`Draft an invoice for ${clientName}`}
        onClick={() =>
          run(
            () => draft(clientId),
            (id) => router.push(`/money/${id}` as Route),
          )
        }
      >
        {children}
      </Button>
      {error ? (
        <small role="alert" className={styles.wrong}>
          {error}
        </small>
      ) : null}
    </>
  );
}
