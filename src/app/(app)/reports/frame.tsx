import type { ReactNode } from "react";
import { MANAGERS_ONLY } from "@/server/reports/managers";
import { PageTop } from "@/ui/page-top";
import { Tabs, type Tab } from "../_tabs/tabs";
import styles from "./frame.module.css";

const REPORTS: Tab[] = [
  { href: "/reports", label: "Earned" },
  { href: "/reports/months", label: "Twelve months" },
  { href: "/reports/unbilled", label: "Not billed" },
  { href: "/reports/payments", label: "Payments" },
  { href: "/reports/client", label: "For a client" },
  { href: "/reports/people", label: "People" },
  { href: "/reports/capacity", label: "Capacity" },
  { href: "/reports/contractors", label: "Contractors" },
];

/** All that a member can open: their own hours. */
const MEMBERS: Tab[] = [
  { href: "/reports", label: "Hours" },
  { href: "/reports/people", label: "Billable share" },
];

type Props = {
  here: string;
  canManage: boolean;
  title: string;
  attention?: string;
  picture?: ReactNode;
  children?: ReactNode;
};

/** What every report's page has in common: the headline, a picture on the dark field, and the way to the others. */
export function ReportFrame({ here, canManage, title, attention, picture, children }: Props) {
  return (
    <main>
      <PageTop here="/reports" title={title} attention={attention}>
        {picture}
      </PageTop>
      <Tabs name="Reports" tabs={canManage ? REPORTS : MEMBERS} here={here} />
      {children ? <section className={styles.report}>{children}</section> : null}
    </main>
  );
}

export const ManagersOnly = ({ here }: { here: string }) => (
  <ReportFrame here={here} canManage={false} title={MANAGERS_ONLY} />
);
