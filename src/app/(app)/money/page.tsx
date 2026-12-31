import type { Metadata } from "next";
import { PageTop } from "@/ui/page-top";

export const metadata: Metadata = { title: "Money" };

export default function MoneyPage() {
  return <PageTop here="/money" title="Money" />;
}
