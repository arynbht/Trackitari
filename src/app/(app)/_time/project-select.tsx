"use client";

import type { QuickAddProject } from "@/domain/quick-add";
import { SelectField } from "@/ui/field";

type Props = { projects: QuickAddProject[]; value: string; onChange: (id: string) => void };

/** Pick a project, grouped under its client. */
export function ProjectSelect({ projects, value, onChange }: Props) {
  const clients = [...new Set(projects.map((p) => p.clientName))].sort();
  return (
    <SelectField label="Client and project" required value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="" disabled>
        Choose one
      </option>
      {clients.map((client) => (
        <optgroup key={client} label={client}>
          {projects
            .filter((p) => p.clientName === client)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {client}, {p.name}
              </option>
            ))}
        </optgroup>
      ))}
    </SelectField>
  );
}
