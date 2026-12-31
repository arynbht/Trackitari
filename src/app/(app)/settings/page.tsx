import type { Metadata } from "next";
import { PageTop } from "@/ui/page-top";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return <PageTop here="/settings" title="Settings" />;
}
