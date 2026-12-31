"use client";

import { unstable_rethrow } from "next/navigation";
import { createContext, use, useCallback, useMemo, type ReactNode } from "react";
import type { Result } from "@/server/action";
import type { TimeProject } from "@/server/time";
import { saveEntry } from "./actions";
import { forget, keep, type Owner, type TypedTime } from "./kept-time";

const PATIENCE = 12_000;

export type Reached<T> = { reached: true; result: Result<T> } | { reached: false; error: unknown };

/** Asks the server, and gives up on a line so bad that nothing comes back. */
export async function reach<T>(work: () => Promise<Result<T>>): Promise<Reached<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("The server took too long")), PATIENCE);
  });
  try {
    return { reached: true, result: await Promise.race([work(), tooLong]) };
  } catch (error) {
    return { reached: false, error };
  } finally {
    clearTimeout(timer);
  }
}

type New = {
  /** Made once for each piece of time, however often it is sent. */
  id: string;
  entry: TypedTime;
  clientName: string;
};

/** `kept` when it is waiting on this device and not with the server yet. */
export type Added = "saved" | "kept";

/** For a change to time the server has already. Only new time is kept on the device. */
export const UNREACHED = "Trackitari couldn't be reached, so nothing was saved. Check your connection and try again.";

async function add(owner: Owner | null, { id, entry, clientName }: New): Promise<Result<Added>> {
  const who = owner ? { userId: owner.userId, workspaceId: owner.workspaceId } : undefined;
  const answer = await reach(() => saveEntry({ ...entry, id: null, newId: id, owner: who }));
  if (answer.reached) {
    if (!answer.result.ok) return answer.result;
    forget(id);
    return { ok: true, data: "saved" };
  }
  const isKept = owner !== null && keep({ ...owner, id, clientName, entry, problem: null });
  // Someone whose sign-in ran out is on their way to sign in again. Their time is kept until then.
  unstable_rethrow(answer.error);
  return isKept ? { ok: true, data: "kept" } : { ok: false, error: UNREACHED };
}

type Adding = {
  /** The projects as this page last knew them, so there is something to choose from with no connection. */
  projects: TimeProject[];
  addTime: (time: New) => Promise<Result<Added>>;
};

const AddingTime = createContext<Adding>({ projects: [], addTime: (time) => add(null, time) });

export const useAddTime = () => use(AddingTime);

export function AddTimeProvider({
  owner: { userId, workspaceId, workspaceName },
  projects,
  children,
}: {
  owner: Owner;
  projects: TimeProject[];
  children: ReactNode;
}) {
  const addTime = useCallback(
    (time: New) => add({ userId, workspaceId, workspaceName }, time),
    [userId, workspaceId, workspaceName],
  );
  const adding = useMemo(() => ({ projects, addTime }), [projects, addTime]);
  return <AddingTime value={adding}>{children}</AddingTime>;
}
