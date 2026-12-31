import type { Metadata } from "next";
import { PageTop } from "@/ui/page-top";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage() {
  return <PageTop here="/reports" title="Reports" />;
}
