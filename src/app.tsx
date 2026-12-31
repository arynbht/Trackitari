import { useEffect, useState, type ReactNode } from "react";
import type { Tx } from "./data/db";
import type { Me } from "./data/me";
import { business } from "./data/schema";
import { openProjects } from "./data/time";
import { localDate } from "./domain/time";
import { ClientScreen } from "./screens/clients/client-screen";
import { ClientsScreen } from "./screens/clients/clients-screen";
import { FindBox } from "./screens/find/find-box";
import { NewMenu } from "./screens/find/new-menu";
import { TimeScreen } from "./screens/time/time-screen";
import { ProjectScreen } from "./screens/projects/project-screen";
import { SettingsScreen } from "./screens/settings/settings-screen";
import { TodayScreen } from "./screens/today/today-screen";
import { app, useLoad } from "./ui/app";
import { BarToolsProvider } from "./ui/bar-tools";
import footer from "./ui/footer.module.css";
import { Link } from "./ui/link";
import { Problem } from "./ui/notice";
import { useRoute, type Route } from "./ui/route";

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
  settings: () => <SettingsScreen />,
  time: (route) => <TimeScreen route={route} />,
};

async function frame(tx: Tx, me: Me, now: Date) {
  const [mine] = await tx.select({ name: business.name }).from(business);
  const [project] = await openProjects(tx);
  return {
    name: mine?.name ?? "",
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
      {screen?.(route)}
      <footer className={footer.footer}>
        {data?.name ? <b>{data.name}</b> : null}
        <Link href="/settings">Settings</Link>
        {app().sample ? <span>Sample data. Nothing you change here is kept.</span> : null}
      </footer>
    </BarToolsProvider>
  );
}

/** A backup that fails says so on every page, because nobody looks for one until it is needed. */
function BackupTrouble() {
  const [reason, setReason] = useState<string | null>(null);
  useEffect(() => app().onBackupFailed(setReason), []);
  return <Problem>{reason ? `Today’s backup wasn’t made. ${reason}` : null}</Problem>;
}
