"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { formatMoney } from "@/domain/money";
import type { Price } from "@/server/invoices-prices";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { draftPrice } from "./actions";
import styles from "./price-rows.module.css";

/** Fixed prices on no invoice yet. They wait for someone to say the work is done. */
export function PriceRows({ prices, currency }: { prices: Price[]; currency: string }) {
  return (
    <section className={styles.prices}>
      <h2>Fixed prices not billed yet</h2>
      <ul>
        {prices.map((price) => (
          <PriceRow key={price.projectId} price={price} currency={currency} />
        ))}
      </ul>
    </section>
  );
}

function PriceRow({ price, currency }: { price: Price; currency: string }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  const { projectId, projectName, clientName, cents } = price;
  return (
    <li className={styles.row}>
      <span className={styles.what}>
        <b>{projectName}</b>
        <span>{clientName}</span>
      </span>
      <b className={styles.amount}>{formatMoney(cents, currency)}</b>
      <Button
        disabled={busy}
        aria-label={`Bill the price of ${projectName} for ${clientName}`}
        onClick={() =>
          run(
            () => draftPrice(projectId),
            (id) => router.push(`/money/${id}` as Route),
          )
        }
      >
        Bill the price
      </Button>
      <Problem>{error}</Problem>
    </li>
  );
}
