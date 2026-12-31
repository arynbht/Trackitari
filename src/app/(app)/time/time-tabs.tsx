import type { Route } from "next";
import Link from "next/link";
import styles from "./time-tabs.module.css";

const TABS = [
  { href: "/today", label: "Day" },
  { href: "/time", label: "Week" },
  { href: "/time/month", label: "Month" },
  { href: "/time/log", label: "Log" },
] as const;

/** The four ways to look at time, from one day to all of it. */
export function TimeTabs({ here }: { here: "Week" | "Month" | "Log" }) {
  return (
    <nav className={styles.tabs} aria-label="Ways to see time">
      {TABS.map(({ href, label }) => (
        <Link key={href} href={href as Route} aria-current={label === here ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
