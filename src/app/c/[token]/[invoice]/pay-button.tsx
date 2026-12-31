"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/ui/button";

/** Off while the payment page opens, so one press is one payment. */
export function PayButton({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <Button look="main" type="submit" disabled={pending}>
      {children}
    </Button>
  );
}
