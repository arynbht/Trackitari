"use client";

import { useState } from "react";
import { Button } from "@/ui/button";
import { CopyLink } from "@/ui/copy-link";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { connectComputer, disconnectComputer } from "./actions";
import styles from "./connections.module.css";
import { Part } from "./part";

type Props = { devices: { id: string; name: string; heard: string | null }[]; minutes: number };

export function ClaudeCodePart({ devices, minutes }: Props) {
  const [name, setName] = useState("");
  const [made, setMade] = useState<{ address: string; key: string } | null>(null);
  const { run, busy, error } = useAction();
  return (
    <Part title="Claude Code" minutes={minutes}>
      <p>
        Time you spend in Claude Code on a client&apos;s repository counts too, even before you commit. Your computer
        sends the repository&apos;s name and the time, and nothing you type.
      </p>
      {devices.length ? (
        <ul className={styles.rows}>
          {devices.map((device) => (
            <li key={device.id}>
              <span>
                <b>{device.name}</b>
              </span>
              <span className={styles.state}>{device.heard ? `Heard from ${device.heard}` : "Not heard from yet"}</span>
              <Button
                look="text"
                aria-label={`Disconnect ${device.name}`}
                disabled={busy}
                onClick={() => run(() => disconnectComputer(device.id))}
              >
                Disconnect
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {made ? (
        <div role="status" className={styles.steps}>
          <p>
            <b>Run these two on that computer.</b> The second one holds its key, which is shown only now.
          </p>
          <CopyLink
            label="Get the helper"
            url={`curl -fsSL ${made.address}/trackitari-claude.mjs -o ~/.trackitari-claude.mjs`}
          />
          <CopyLink label="Connect it" url={`node ~/.trackitari-claude.mjs connect ${made.address} ${made.key}`} />
        </div>
      ) : (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            run(
              () => connectComputer(name),
              (device) => {
                setMade(device);
                setName("");
              },
            );
          }}
        >
          <TextField
            label="Name this computer"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Work laptop"
            required
          />
          <Problem>{error}</Problem>
          <Button type="submit" disabled={busy}>
            {busy ? "Making its key" : "Connect a computer"}
          </Button>
        </form>
      )}
    </Part>
  );
}
