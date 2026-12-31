import type { Route } from "next";
import Link from "next/link";
import styles from "./tabs.module.css";

export type Tab = { href: string; label: string };

/** The parts of a place, under its headline: a line of links on a laptop, one to open on a phone. */
export function Tabs({ name, tabs, here }: { name: string; tabs: Tab[]; here: string }) {
  const current = tabs.find((tab) => tab.href === here);
  const links = tabs.map((tab) => (
    <Link key={tab.href} href={tab.href as Route} aria-current={tab.href === here ? "page" : undefined}>
      {tab.label}
    </Link>
  ));
  return (
    <nav aria-label={name} className={styles.tabs}>
      <div className={styles.line}>{links}</div>
      <details className={styles.list}>
        <summary>
          <b>{current?.label}</b>
          <span>All {name.toLowerCase()}</span>
        </summary>
        <div>{links}</div>
      </details>
    </nav>
  );
}
