import { Link } from "@/ui/link";
import styles from "./money-links.module.css";

const PARTS = [
  { href: "/money", label: "Invoices" },
  { href: "/money/estimates", label: "Estimates" },
  { href: "/money/expenses", label: "Expenses" },
  { href: "/money/repeating", label: "Repeating" },
  { href: "/reports", label: "Reports" },
] as const;

/** The parts of Money, at the right end of the headline. */
export function MoneyLinks({ here }: { here: (typeof PARTS)[number]["href"] }) {
  return (
    <nav aria-label="Money" className={styles.links}>
      {PARTS.map(({ href, label }) => (
        <Link key={href} href={href} aria-current={href === here ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
