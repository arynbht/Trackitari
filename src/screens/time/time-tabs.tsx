import { Link } from "@/ui/link";
import styles from "./time-tabs.module.css";

const TABS = [
  { href: "/today", label: "Day" },
  { href: "/time", label: "Week" },
  { href: "/time/month", label: "Month" },
  { href: "/time/log", label: "Log" },
  { href: "/reports", label: "Reports" },
] as const;

/** The ways to look at time, from one day to all of it, and what it came to. */
export function TimeTabs({ here }: { here: "Week" | "Month" | "Log" }) {
  return (
    <nav className={styles.tabs} aria-label="Ways to see time">
      {TABS.map(({ href, label }) => (
        <Link key={href} href={href} aria-current={label === here ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
