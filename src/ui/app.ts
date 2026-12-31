import { useEffect, useState, useSyncExternalStore } from "react";
import type { z } from "zod";
import type { Tx } from "@/data/db";
import { meOf, type Me } from "@/data/me";
import { messageFrom, type Result } from "@/data/refusal";
import type { Native } from "@/native/native";

let opened: Native | null = null;
let version = 0;
const readers = new Set<() => void>();

/** The computer this window runs on, set once before anything is drawn. A test sets its own. */
export function openApp(native: Native): void {
  opened = native;
  changed();
}

export function app(): Native {
  if (!opened) throw new Error("openApp has to run first.");
  return opened;
}

/** Every page on screen reads its facts again. */
export function changed(): void {
  version += 1;
  for (const read of readers) read();
}

function listen(read: () => void) {
  readers.add(read);
  return () => readers.delete(read);
}

type Work<T> = (tx: Tx, me: Me, now: Date) => Promise<T>;

export const read = <T>(work: Work<T>): Promise<T> =>
  app().store.read(async (tx) => work(tx, await meOf(tx), app().now()));

/**
 * Wraps a change someone makes: checks what they typed, saves all of it or none of it, then shows
 * the new facts everywhere.
 */
export function action<S extends z.ZodType, T>(
  input: S,
  work: (tx: Tx, me: Me, data: z.output<S>, now: Date) => Promise<T>,
): (raw: z.input<S>) => Promise<Result<T>> {
  return async (raw) => {
    const typed = input.safeParse(raw);
    if (!typed.success) {
      return { ok: false, error: typed.error.issues[0]?.message ?? "Something in that form isn't right." };
    }
    try {
      const data = await app().store.write(async (tx) => work(tx, await meOf(tx), typed.data, app().now()));
      changed();
      return { ok: true, data };
    } catch (error) {
      const message = messageFrom(error);
      if (!message) console.error(error);
      return { ok: false, error: message ?? "That didn't save. Nothing was changed. Try again." };
    }
  };
}

type Loaded<T> = { data: T | undefined; problem: string | null };

/**
 * What a page shows, read again after every change. Wrap `load` in useCallback, so it only runs
 * again when what it reads is different.
 */
export function useLoad<T>(load: Work<T>): Loaded<T> {
  const seen = useSyncExternalStore(listen, () => version);
  const [state, setState] = useState<Loaded<T>>({ data: undefined, problem: null });
  useEffect(() => {
    let current = true;
    read(load).then(
      (data) => current && setState({ data, problem: null }),
      (error: unknown) => {
        const problem = messageFrom(error);
        if (!problem) console.error(error);
        if (current) setState((old) => ({ ...old, problem: problem ?? "This page couldn't be read. Try again." }));
      },
    );
    return () => {
      current = false;
    };
  }, [seen, load]);
  return state;
}
