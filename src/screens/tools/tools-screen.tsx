import { useLoad } from "@/ui/app";
import { PageTop } from "@/ui/page-top";
import { Unread } from "@/ui/unread";
import { CalendarPart } from "./calendar-part";
import { loadTools } from "./folder-actions";
import { FolderPart } from "./folder-part";
import { SessionPart } from "./session-part";

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];

export function ToolsScreen() {
  const { data, problem } = useLoad(loadTools);
  if (!data) return <Unread here="/settings" problem={problem} />;
  return (
    <main>
      <PageTop here="/settings" {...headline(data)} />
      <FolderPart />
      <SessionPart />
      <CalendarPart />
    </main>
  );
}

function headline({ folders, calendars, claudeCode }: Awaited<ReturnType<typeof loadTools>>) {
  const read = folders.filter((folder) => !folder.notForAClient);
  const on = [read.length > 0, claudeCode, calendars.length > 0].filter(Boolean).length;
  if (!on) return { title: "Nothing fills in your day yet.", attention: "Start by adding a project folder." };
  const title = on === 1 ? "One tool fills in your day." : `${NUMBERS[on]} tools fill in your day.`;
  const unsaid = read.filter((folder) => !folder.projectId).length;
  if (!unsaid) return { title };
  const count = NUMBERS[unsaid] ?? unsaid;
  return { title, attention: `${count} ${unsaid === 1 ? "folder has" : "folders have"} no client yet.` };
}
