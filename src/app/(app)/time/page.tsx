import type { Metadata } from "next";
import { PageTop } from "@/ui/page-top";

export const metadata: Metadata = { title: "Time" };

export default function TimePage() {
  return <PageTop here="/time" title="Time" />;
}
