"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";
import type { Result } from "@/server/action";

/** Runs a change: whether it is under way, and what went wrong in words. */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const run = <T>(work: () => Promise<Result<T>>, onDone?: (data: T) => void) =>
    start(async () => {
      setError(null);
      const result = await attempt(work);
      if (result.ok) onDone?.(result.data);
      else setError(result.error);
    });
  return { run, busy, error, setError };
}

/** A change that never got there, such as on a train, is an error in words and not a lost page. */
async function attempt<T>(work: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await work();
  } catch (error) {
    unstable_rethrow(error);
    return {
      ok: false,
      error: "Trackitari couldn't be reached, so nothing was saved. Check your connection and try again.",
    };
  }
}
