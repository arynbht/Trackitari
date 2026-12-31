import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./top-bar.module.css";

const PLACES = [
  { href: "/today", label: "Today" },
  { href: "/time", label: "Time" },
  { href: "/clients", label: "Clients" },
  { href: "/money", label: "Money" },
  { href: "/reports", label: "Reports" },
] as const;

/** Pages the footer links to have no place of their own in the bar. */
export type Place =
  (typeof PLACES)[number]["href"] | "/settings" | "/connections" | "/team" | "/automations" | "/import";

/** The app's one navigation. `children` sits at its right end. Render it inside a `.field`. */
export function TopBar({ here, children }: { here: Place; children?: ReactNode }) {
  return (
    <header className={styles.bar}>
      <b className={styles.brand}>Trackitari</b>
      <nav aria-label="Main" className={styles.nav}>
        {PLACES.map((place) => (
          <Link key={place.href} href={place.href} aria-current={place.href === here ? "page" : undefined}>
            {place.label}
          </Link>
        ))}
      </nav>
      {children}
    </header>
  );
}
