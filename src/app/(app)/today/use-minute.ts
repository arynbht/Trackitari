import { useEffect, useState } from "react";

/** The minute of the day, kept current while the page is open. */
export function useMinute(start: number | null, ticking: boolean): number | null {
  const [passed, setPassed] = useState(0);
  useEffect(() => {
    if (start === null || !ticking) return;
    const opened = Date.now();
    const timer = setInterval(() => setPassed(Math.floor((Date.now() - opened) / 60_000)), 10_000);
    return () => clearInterval(timer);
  }, [start, ticking]);
  return start === null ? null : Math.min(1439, start + passed);
}
