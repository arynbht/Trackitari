import type { Metadata } from "next";
import { PageTop } from "@/ui/page-top";

export const metadata: Metadata = { title: "Clients" };

export default function ClientsPage() {
  return <PageTop here="/clients" title="Clients" />;
}
