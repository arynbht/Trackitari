"use client";

import { useTransition } from "react";
import { openWorkspace } from "../settings/actions";
import styles from "../layout.module.css";

type Props = { mine: { id: string; name: string }[]; open: string };

/** Only for someone in more than one workspace. */
export function WorkspaceSwitch({ mine, open }: Props) {
  const [going, go] = useTransition();
  return (
    <select
      className={styles.switch}
      aria-label="Workspace"
      value={open}
      disabled={going}
      onChange={({ target }) => go(() => openWorkspace(target.value))}
    >
      {mine.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );
}
