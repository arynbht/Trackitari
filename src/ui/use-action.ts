"use client";

import { useState, useTransition } from "react";
import type { Result } from "@/server/action";

/** Runs a change: whether it is under way, and what went wrong in words. */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const run = <T>(work: () => Promise<Result<T>>, onDone?: (data: T) => void) =>
    start(async () => {
      setError(null);
      const result = await work();
      if (result.ok) onDone?.(result.data);
      else setError(result.error);
    });
  return { run, busy, error, setError };
}
