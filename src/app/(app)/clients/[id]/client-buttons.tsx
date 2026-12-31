"use client";

import { useState } from "react";
import type { ClientDetails } from "@/server/projects";
import { Button } from "@/ui/button";
import { ClientDialog } from "../client-dialog";

/** Opens the client's window, from the headline and from what was agreed. */
export function ChangeClient({ client, look }: { client: ClientDetails; look: "second" | "text" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        look={look}
        aria-label={look === "text" ? "Change what you agreed" : undefined}
        onClick={() => setOpen(true)}
      >
        Change
      </Button>
      <ClientDialog open={open} onClose={() => setOpen(false)} client={client} />
    </>
  );
}
