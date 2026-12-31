import { Tabs } from "../_tabs/tabs";

const PARTS = [
  { href: "/team", label: "People and weeks" },
  { href: "/team/reports", label: "Daily reports" },
];

export const TeamTabs = ({ here }: { here: string }) => <Tabs name="Team pages" tabs={PARTS} here={here} />;
