"use client";

import { useState } from "react";
import { Button } from "./button";
import styles from "./copy-link.module.css";

type Props = { url: string; label?: string };

/** Something to pass on, with a button to copy it. It can always be selected by hand too. */
export function CopyLink({ url, label = "Link" }: Props) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={styles.copy}>
      <input readOnly value={url} aria-label={label} onFocus={(event) => event.target.select()} />
      <Button
        onClick={() =>
          navigator.clipboard.writeText(url).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
      >
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}
