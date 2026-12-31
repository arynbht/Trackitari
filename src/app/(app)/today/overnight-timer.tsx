"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { formatDate } from "@/domain/time";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { stop } from "../_time/actions";
import styles from "./today.module.css";

/** A timer left on from another day, which the picture of today can't show. */
export function OvernightTimer({ date }: { date: string }) {
  const [error, setError] = useState<string | null>(null);
  const [working, startWork] = useTransition();
  const stopNow = () =>
    startWork(async () => {
      const result = await stop(null);
      setError(result.ok ? null : result.error);
    });
  return (
    <div className={styles.overnight}>
      <p>A timer from {formatDate(date, "long")} is still running.</p>
      <Button disabled={working} onClick={stopNow}>
        Stop it now
      </Button>
      <Link href={`/today?day=${date}`}>Set when it really stopped</Link>
      <Problem>{error}</Problem>
    </div>
  );
}
