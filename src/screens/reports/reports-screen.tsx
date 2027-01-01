import type { ReactNode } from "react";
import type { ReportPage } from "@/domain/report-pages";
import type { Route } from "@/ui/route";
import { AccountsScreen } from "./accounts-screen";
import { ClientWorkScreen } from "./client-work-screen";
import { DaysScreen } from "./days-screen";
import { EarnedScreen } from "./earned-screen";
import { OpenWorkScreen } from "./open-work-screen";
import { OwedScreen } from "./owed-screen";
import { PaymentsScreen } from "./payments-screen";

const PAGES: Record<ReportPage, (params: URLSearchParams) => ReactNode> = {
  "/reports": (params) => <EarnedScreen params={params} />,
  "/reports/unbilled": () => <OpenWorkScreen />,
  "/reports/owed": () => <OwedScreen />,
  "/reports/payments": (params) => <PaymentsScreen params={params} />,
  "/reports/client": (params) => <ClientWorkScreen params={params} />,
  "/reports/days": (params) => <DaysScreen params={params} />,
  "/reports/accounts": (params) => <AccountsScreen params={params} />,
};

const isPage = (path: string): path is ReportPage => Object.hasOwn(PAGES, path);

/** What the work came to, one question on each page. */
export const ReportsScreen = ({ route: { path, params } }: { route: Route }) =>
  PAGES[isPage(path) ? path : "/reports"](params);
