"use client";

import { useState } from "react";
import { formatDate } from "@/domain/time";
import { Button } from "@/ui/button";
import { CopyLink } from "@/ui/copy-link";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { clientLink, closeClientLinks } from "../../money/actions";
import parts from "../_parts/parts.module.css";
import { Section } from "../_parts/section";

type Props = {
  clientId: string;
  name: string;
  /** The last day a link works, or null when they have none. */
  until: string | null;
};

/** The page a client can open without signing in. A link is shown once, when it is made. */
export function TheirPage({ clientId, name, until }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  return (
    <Section
      title="Their page"
      action={
        <Button look="text" disabled={busy} onClick={() => run(() => clientLink(clientId), setUrl)}>
          Get a link
        </Button>
      }
    >
      <Problem>{url ? null : error}</Problem>
      <p>
        {until
          ? `${name} can see and pay what you sent. Their link works until ${formatDate(until, "full")}.`
          : `${name} has no link that works, so nobody there can open it.`}
      </p>
      <Dialog open={url !== null} onClose={() => setUrl(null)} title={`A link for ${name}`}>
        <div className={parts.form}>
          <p>Anyone with this link can see and pay what you have sent {name}. It works for a year.</p>
          <CopyLink url={url ?? ""} />
          <Problem>{error}</Problem>
          <Button
            look="text"
            disabled={busy}
            onClick={() =>
              run(
                () => closeClientLinks(clientId),
                () => setUrl(null),
              )
            }
          >
            Sent one to the wrong person? Turn off every link
          </Button>
        </div>
      </Dialog>
    </Section>
  );
}
