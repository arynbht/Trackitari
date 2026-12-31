import type { Metadata } from "next";
import type { ReactNode } from "react";

/** Private to one client: kept out of search, and the address is never passed on to another site. */
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function ClientLayout({ children }: { children: ReactNode }) {
  return children;
}
