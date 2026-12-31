import type { Metadata } from "next";
import { PageTop } from "@/ui/page-top";
import { MoneyLinks } from "../money-links";

export const metadata: Metadata = { title: "Estimates" };

export default function EstimatesPage() {
  return <PageTop here="/money" title="Estimates" action={<MoneyLinks here="/money/estimates" />} />;
}
