"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";

/**
 * A window that opens from its own button, or from an address such as /money?new=invoice. Closing it
 * clears the address, so going back or loading the page again doesn't bring it up.
 */
export function useAsked(what: string) {
  const path = usePathname();
  const address = useSearchParams();
  const asked = address?.get("new") === what;
  const [pressed, setPressed] = useState(false);
  return {
    open: asked || pressed,
    /** What the address says it is for, such as the client. */
    about: (name: string) => (asked ? (address?.get(name) ?? "") : ""),
    show: () => setPressed(true),
    close: () => {
      setPressed(false);
      if (asked) window.history.replaceState(null, "", path);
    },
  };
}
