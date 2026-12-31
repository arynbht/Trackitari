import type { Metadata } from "next";
import { PageTop } from "@/ui/page-top";

export const metadata: Metadata = { title: "Automations" };

export default function AutomationsPage() {
  return <PageTop here="/automations" title="Automations" />;
}
