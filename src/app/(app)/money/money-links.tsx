import Link from "next/link";
import styles from "./money-links.module.css";

const PARTS = [
  { href: "/money", label: "Invoices" },
  { href: "/money/estimates", label: "Estimates" },
  { href: "/money/repeating", label: "Repeating" },
  { href: "/money/expenses", label: "Expenses" },
] as const;

/** The parts of Money, at the right end of the headline. */
export function MoneyLinks({ here }: { here: (typeof PARTS)[number]["href"] }) {
  return (
    <nav aria-label="Money" className={styles.links}>
      {PARTS.map((part) => (
        <Link key={part.href} href={part.href} aria-current={part.href === here ? "page" : undefined}>
          {part.label}
        </Link>
      ))}
    </nav>
  );
}
