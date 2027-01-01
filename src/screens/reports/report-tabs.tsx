import { REPORT_PAGES, type ReportPage } from "@/domain/report-pages";
import { Link } from "@/ui/link";
import s from "./report-tabs.module.css";

/** The reports, under the headline: a line of links on a laptop, one to open on a phone. */
export function ReportTabs({ here }: { here: ReportPage }) {
  const links = REPORT_PAGES.map(({ href, label }) => (
    <Link key={href} href={href} aria-current={href === here ? "page" : undefined}>
      {label}
    </Link>
  ));
  return (
    <nav aria-label="Reports" className={s.tabs}>
      <div className={s.line}>{links}</div>
      <details className={s.list}>
        <summary>
          <b>{REPORT_PAGES.find(({ href }) => href === here)?.label}</b>
          <span>All reports</span>
        </summary>
        <div>{links}</div>
      </details>
    </nav>
  );
}
