import type { Metadata } from "next";
import { PageTop } from "@/ui/page-top";

export const metadata: Metadata = { title: "Import" };

export default function ImportPage() {
  return <PageTop here="/import" title="Import" />;
}
