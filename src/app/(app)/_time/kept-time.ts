"use client";

import { useMemo, useSyncExternalStore } from "react";

/** Time as someone typed it, before the server has seen it. */
export type TypedTime = {
  projectId: string;
  date: string;
  start: number | null;
  minutes: number;
  note: string;
  taskId: string | null;
};

/** Whose time it is. It is only ever sent as them, to the workspace it was typed in. */
export type Owner = { userId: string; workspaceId: string; workspaceName: string };

export type KeptTime = Owner & {
  /** Becomes the entry's id, so sending it twice logs it once. */
  id: string;
  clientName: string;
  entry: TypedTime;
  /** Why the server refused it, once it has. */
  problem: string | null;
};

// One item to a key, so two tabs never write over each other's.
const PREFIX = "trackitari.kept-time.";
const CHANGED = "trackitari:kept-time";

const tell = () => window.dispatchEvent(new Event(CHANGED));

/** False when the browser won't hold it, such as when its storage is full or switched off. */
export function keep(time: KeptTime): boolean {
  try {
    localStorage.setItem(PREFIX + time.id, JSON.stringify(time));
  } catch {
    return false;
  }
  tell();
  return true;
}

export function forget(id: string): void {
  if (snapshot() === "") return;
  localStorage.removeItem(PREFIX + id);
  tell();
}

/** One piece of time to a line. The same text means nothing changed. */
function snapshot(): string {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(PREFIX))
      .sort()
      .map((key) => localStorage.getItem(key) ?? "")
      .join("\n");
  } catch {
    // A browser that refuses to open its storage is keeping nothing.
    return "";
  }
}

function parse(text: string, userId: string): KeptTime[] {
  if (!text) return [];
  const all = text.split("\n").map((line) => JSON.parse(line) as KeptTime);
  return all
    .filter((time) => time.userId === userId)
    .sort((a, b) => (a.entry.date === b.entry.date ? (a.id < b.id ? -1 : 1) : a.entry.date < b.entry.date ? -1 : 1));
}

/** What this device keeps for one person, in every workspace of theirs. */
export const keptFor = (userId: string): KeptTime[] => parse(snapshot(), userId);

function listen(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useKept(userId: string): KeptTime[] {
  const text = useSyncExternalStore(listen, snapshot, () => "");
  return useMemo(() => parse(text, userId), [text, userId]);
}
