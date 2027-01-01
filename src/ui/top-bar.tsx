import { Link } from "@/ui/link";
import { BarTools } from "./bar-tools";
import styles from "./top-bar.module.css";

const PLACES = [
  { href: "/today", label: "Today" },
  { href: "/time", label: "Time" },
  { href: "/clients", label: "Clients" },
  { href: "/money", label: "Money" },
] as const;

/** Settings is in the footer, and Reports open from Time and Money, so they have no place in the bar.
 * Empty is nowhere: a page that couldn't be shown. */
export type Place = (typeof PLACES)[number]["href"] | "/settings" | "";

/** The app's one navigation, with the tools the app's layout gives it. Render it inside a `.field`. */
export function TopBar({ here }: { here: Place }) {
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
      <BarTools />
    </header>
  );
}
