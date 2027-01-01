import { PageTop } from "@/ui/page-top";
import { CalendarPart } from "./calendar-part";
import { FolderPart } from "./folder-part";
import { SessionPart } from "./session-part";

export function ToolsScreen() {
  return (
    <main>
      <PageTop here="/settings" title="Tools that fill in your day." />
      <FolderPart />
      <SessionPart />
      <CalendarPart />
    </main>
  );
}
