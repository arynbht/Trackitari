import type { Route } from "@/ui/route";
import { LogScreen } from "./log/log-screen";
import { MonthScreen } from "./month/month-screen";
import { WeekScreen } from "./week-screen";

/** Time by the week, by the month, or all of it as a log. */
export function TimeScreen({ route: { path, params } }: { route: Route }) {
  if (path === "/time/month") return <MonthScreen params={params} />;
  if (path === "/time/log") return <LogScreen params={params} />;
  return <WeekScreen params={params} />;
}
