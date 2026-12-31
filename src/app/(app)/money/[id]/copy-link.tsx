"use client";

import { useState } from "react";
import { Button } from "@/ui/button";
import styles from "./invoice.module.css";

/** A link to pass on, with a button to copy it. It can always be selected by hand too. */
export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={styles.copy}>
      <input readOnly value={url} aria-label="Link" onFocus={(event) => event.target.select()} />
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
