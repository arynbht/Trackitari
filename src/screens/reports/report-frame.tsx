import type { ReactNode } from "react";
import type { ReportPage } from "@/domain/report-pages";
import { Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { MoneyLinks } from "../money/money-links";
import { ReportTabs } from "./report-tabs";
import s from "./reports.module.css";

type Props = {
  here: ReportPage;
  title: string;
  attention?: string | null;
  problem: string | null;
  picture?: ReactNode;
  children?: ReactNode;
};

/** What every report's page has in common: the headline, a picture on the dark field, and the way to the others. */
export function ReportFrame({ here, title, attention, problem, picture, children }: Props) {
  return (
    <main>
      <PageTop here="/money" title={title} attention={attention} action={<MoneyLinks here="/reports" />}>
        {picture}
      </PageTop>
      <ReportTabs here={here} />
      <Problem>{problem}</Problem>
      <section className={s.report} aria-label="Figures">
        {children}
      </section>
    </main>
  );
}
