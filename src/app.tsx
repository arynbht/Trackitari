import { useEffect, useState, type ReactNode } from "react";
import type { Tx } from "./data/db";
import type { Me } from "./data/me";
import { business } from "./data/schema";
import { openProjects } from "./data/time";
import { localDate } from "./domain/time";
import { BackupsScreen } from "./screens/backups/backups-screen";
import { ClientScreen } from "./screens/clients/client-screen";
import { ClientsScreen } from "./screens/clients/clients-screen";
import { FindBox } from "./screens/find/find-box";
import { NewMenu } from "./screens/find/new-menu";
import { ExpensesScreen } from "./screens/money/expenses/expenses-screen";
import { CreditScreen } from "./screens/money/credit-screen";
import { ImportScreen } from "./screens/import/import-screen";
import { EstimateScreen } from "./screens/money/estimates/estimate-screen";
import { EstimatesScreen } from "./screens/money/estimates/estimates-screen";
import { InvoiceScreen } from "./screens/money/invoice-screen";
import { MoneyScreen } from "./screens/money/money-screen";
import { RepeatingScreen } from "./screens/money/repeating-screen";
import { TimeScreen } from "./screens/time/time-screen";
import { ProjectScreen } from "./screens/projects/project-screen";
import { ReportsScreen } from "./screens/reports/reports-screen";
import { SettingsScreen } from "./screens/settings/settings-screen";
import { StartScreen } from "./screens/start/start-screen";
import { TodayScreen } from "./screens/today/today-screen";
import { ToolsScreen } from "./screens/tools/tools-screen";
import { app, changed, useLoad } from "./ui/app";
import { BarToolsProvider } from "./ui/bar-tools";
import { Fallen } from "./ui/fallen";
import footer from "./ui/footer.module.css";
import { Link } from "./ui/link";
import { Problem } from "./ui/notice";
import { useRoute, type Route } from "./ui/route";
import { billNow } from "./work/bill-now";
import { fillDay } from "./work/fill-day";
import { readMeetings } from "./work/read-calendar";
import { report } from "@/data/refusal";

/** The first part of an address says which page it is. */
const SCREENS: Record<string, (route: Route) => ReactNode> = {
  today: ({ params }) => <TodayScreen params={params} />,
  clients: ({ path, params }) => {
    const id = path.split("/")[2];
    return id ? <ClientScreen key={id} id={id} /> : <ClientsScreen params={params} />;
  },
  projects: ({ path }) => {
    const id = path.split("/")[2] ?? "";
    return <ProjectScreen key={id} id={id} />;
  },
  money: ({ path, params }) => {
    const [id, which = ""] = path.split("/").slice(2);
    if (id === "expenses") return <ExpensesScreen params={params} />;
    if (id === "credits") return <CreditScreen key={which} id={which} />;
    if (id === "repeating") return <RepeatingScreen />;
    if (id === "estimates") return which ? <EstimateScreen id={which} /> : <EstimatesScreen />;
    return id ? <InvoiceScreen key={id} id={id} /> : <MoneyScreen />;
  },
  settings: ({ path }) => {
    const part = path.split("/")[2];
    if (part === "tools") return <ToolsScreen />;
    return part === "backups" ? <BackupsScreen /> : <SettingsScreen />;
  },
  reports: (route) => <ReportsScreen route={route} />,
  import: () => <ImportScreen />,
  time: (route) => <TimeScreen route={route} />,
};

async function frame(tx: Tx, me: Me, now: Date) {
  const [mine] = await tx.select({ name: business.name, started: business.started }).from(business);
  const [project] = await openProjects(tx);
  return {
    name: mine?.name ?? "",
    started: mine?.started ?? true,
    today: localDate(now, me.timezone),
    who: project?.clientName.split(" ")[0] ?? "a client",
  };
}

export function App() {
  const route = useRoute();
  const { data } = useLoad(frame);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route.path]);
  useTick();
  if (data && !data.started) return <StartScreen />;
  const screen = SCREENS[route.path.split("/")[1] ?? ""] ?? SCREENS.today;
  const tools = data ? (
    <>
      <FindBox example={`45m call with ${data.who} at 2`} />
      <NewMenu today={data.today} />
    </>
  ) : null;
  return (
    <BarToolsProvider tools={tools}>
      <BackupTrouble />
      <Fallen page={`${route.path}?${route.params}`}>{screen?.(route)}</Fallen>
      <footer className={footer.footer}>
        {data?.name ? <b>{data.name}</b> : null}
        <Link href="/settings">Settings</Link>
        {app().sample ? <span>Sample data. Nothing you change here is kept.</span> : null}
      </footer>
    </BarToolsProvider>
  );
}

/**
 * As the app starts and every few minutes after: what came due goes on a draft, also from while the app
 * was closed, and the tools are read. The sample's tools are made up.
 */
function useTick() {
  useEffect(() => {
    const native = app();
    const work = () => {
      void billNow(native).then((made) => made && changed(), report);
      if (!native.sample) void fillDay(native, readMeetings).then((kept) => kept && changed(), report);
    };
    // The installed app may send its first tick before anything listens.
    work();
    return native.onTick(work);
  }, []);
}

/** A backup that fails says so on every page, because nobody looks for one until it is needed. */
function BackupTrouble() {
  const [reason, setReason] = useState<string | null>(null);
  useEffect(() => app().onBackupFailed(setReason), []);
  return <Problem>{reason ? `Today’s backup wasn’t made. ${reason}` : null}</Problem>;
}
