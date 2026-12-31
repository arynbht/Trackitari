import { useEffect, useState } from "react";
import type { TimeProject } from "@/data/time";
import { projectChoices } from "./actions";

/** The projects time can go on, looked up when the window that needs them opens. */
export function useProjects(): TimeProject[] {
  const [projects, setProjects] = useState<TimeProject[]>([]);
  useEffect(() => {
    let open = true;
    void projectChoices().then((choices) => open && setProjects(choices));
    return () => {
      open = false;
    };
  }, []);
  return projects;
}
