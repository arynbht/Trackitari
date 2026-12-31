import type { Metadata } from "next";
import { PageTop } from "@/ui/page-top";

export const metadata: Metadata = { title: "Team" };

export default function TeamPage() {
  return <PageTop here="/team" title="Team" />;
}
