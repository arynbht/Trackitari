"use client";

import { createContext, use, type ReactNode } from "react";

const Tools = createContext<ReactNode>(null);

/** Gives every page's bar the same tools, without each page having to pass them. */
export function BarToolsProvider({ tools, children }: { tools: ReactNode; children: ReactNode }) {
  return <Tools value={tools}>{children}</Tools>;
}

export const BarTools = () => use(Tools);
